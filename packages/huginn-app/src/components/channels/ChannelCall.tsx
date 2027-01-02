import type { Snowflake, Unpacked } from "@huginnjs/shared";

import UserAvatar from "@components/UserAvatar";
import AndroidAudioRouteSelect from "@components/voice/AndroidAudioRouteSelect";
import AndroidCameraFlipButton from "@components/voice/AndroidCameraFlipButton";
import VoiceElement from "@components/voice/VoiceElement";
import VoicePopoutIndicator from "@components/voice/VoicePopoutIndicator";
import VoicePopoutStatus from "@components/voice/VoicePopoutStatus";
import VoiceControls from "@components/VoiceControls";
import { Transition } from "@headlessui/react";
import { useUsers } from "@hooks/api-hooks/userHooks";
import { BackHandlerId, useBackHandler } from "@hooks/useBackHandler";
import { useFullscreen } from "@hooks/useFullscreen";
import { useHover } from "@hooks/useHover";
import { useIsMobile } from "@hooks/useIsMobile";
import { useLookup } from "@hooks/useLookup";
import { useVoicePreferences } from "@hooks/useVoicePreferences";
import { useJoinVoice } from "@hooks/voice/useJoinVoice";
import { useVoiceSnapshot } from "@hooks/voice/useMediaSources";
import { HuginnButton, HuginnLoadingIcon } from "@huginn/frontend-shared";
import { isChildWindow } from "@lib/child-window";
import { getVoiceGridLayout } from "@lib/voice-grid-layout";
import { useThisUser } from "@stores/userStore";
import { useVoiceStore } from "@stores/voiceStore";
import clsx from "clsx";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";

import type { MediaSource } from "@/types";

const minHeight = 250;
const maxHeightPercentage = 60;

export default function ChannelCall(props: { guildId: Snowflake | null; channelId: Snowflake }) {
   const { isJoined, isJoining, join } = useJoinVoice(props.guildId, props.channelId);
   const { voiceState, voiceStates, callStates, speakingStates } = useVoiceStore();

   const { user } = useThisUser();
   const { mediaSources, popoutState } = useVoiceSnapshot();
   const { voicePreferences } = useVoicePreferences();
   const isMobile = useIsMobile();

   const isGuild = props.guildId !== null;
   const thisVoiceStates = useMemo(
      () => voiceStates.filter((x) => x.channelId === props.channelId && (x.guildId ?? null) === props.guildId),
      [voiceStates, props.channelId, props.guildId],
   );
   const thisCallState = isGuild ? undefined : callStates.find((x) => x.channelId === props.channelId);
   const isGridView = isGuild || thisVoiceStates.some((x) => x.isAudioStreaming || x.isScreenSharing || x.isCameraOn);

   const users = useUsers(thisVoiceStates.map((x) => x.userId));
   const usersLookup = useLookup(users, (user) => user.id);
   const usersSpeakingLookup = useLookup(speakingStates, (state) => state.userId);
   const voicePreferencesLookup = useLookup(voicePreferences, (pref) => pref.userId);

   const { cameraSources, microphoneSources, streamAudioSources, streamVideoSources } = useMemo(() => {
      const streamVideoSources: Record<Snowflake, MediaSource> = {};
      const streamAudioSources: Record<Snowflake, MediaSource> = {};
      const microphoneSources: Record<Snowflake, MediaSource> = {};
      const cameraSources: Record<Snowflake, MediaSource> = {};

      for (const mediaSource of mediaSources) {
         if (mediaSource.kind === "camera") cameraSources[mediaSource.userId] = mediaSource;
         if (mediaSource.kind === "microphone") microphoneSources[mediaSource.userId] = mediaSource;
         if (mediaSource.kind === "stream_audio") streamAudioSources[mediaSource.userId] = mediaSource;
         if (mediaSource.kind === "stream_video") streamVideoSources[mediaSource.userId] = mediaSource;
      }

      return { streamVideoSources, streamAudioSources, microphoneSources, cameraSources };
   }, [mediaSources]);

   const isShown = isGuild || thisVoiceStates.length !== 0;
   const isLoading = isGuild ? thisVoiceStates.length === 0 && (isJoining || isJoined) : !thisCallState;

   const [containerRef, showControls] = useHover<HTMLDivElement>([user, isShown]);
   const gridRef = useRef<HTMLDivElement>(null);
   const gridViewportRef = useRef<HTMLDivElement>(null);
   const gridContentRef = useRef<HTMLDivElement>(null);
   const resizerRef = useRef<HTMLDivElement>(null);
   const [isResizing, setIsResizing] = useState(false);
   const [gridSize, setGridSize] = useState<{
      elementWidth: number;
      elementHeight: number;
   }>();
   const [gridHeight, setGridHeight] = useState(minHeight);
   const [isMobileCallHidden, setIsMobileCallHidden] = useState(true);
   const [isMobileControlsHidden, setIsMobileControlHidden] = useState(!isGuild);
   const { isFullscreen, toggleFullscreen } = useFullscreen();
   const [maximizedSource, setMaximizedSource] = useState<Unpacked<typeof mediaSources> | undefined>(undefined);
   const previousChannelId = useRef<Snowflake | undefined>(undefined);

   const isMobileOverlay = isMobile && !isGuild;
   const isOverlay = isFullscreen || isChildWindow() || isMobileOverlay;
   const isResizable = !isGuild && !isOverlay;

   const { openMediaPopoutProducers } = popoutState;
   const participants = thisVoiceStates.filter((state) => {
      if (maximizedSource) return maximizedSource.kind === "camera" && state.userId === maximizedSource.userId;
      return !openMediaPopoutProducers.includes(cameraSources[state.userId]?.producerId ?? "");
   });
   const streams = thisVoiceStates.filter((state) => {
      if (isGuild && !isJoined) return false;
      if (!state.isAudioStreaming && !state.isScreenSharing) return false;
      if (maximizedSource) return maximizedSource.kind !== "camera" && state.userId === maximizedSource.userId;

      const source = streamVideoSources[state.userId] ?? streamAudioSources[state.userId];
      return !openMediaPopoutProducers.includes(source?.producerId ?? "");
   });
   const ringing = maximizedSource ? [] : (thisCallState?.ringing ?? []);
   const tileCount = participants.length + streams.length + ringing.length;

   useEffect(() => {
      if (isGuild) return;

      if (!voiceState.channelId) {
         setMaximizedSource(undefined);
         setIsMobileCallHidden(true);
         previousChannelId.current = undefined;
      } else if (isJoined && previousChannelId.current !== voiceState.channelId) {
         setIsMobileCallHidden(false);
         previousChannelId.current = props.channelId;
      }
   }, [isGuild, isJoined, props.channelId, voiceState.channelId]);

   useEffect(() => {
      setMaximizedSource(undefined);
      setIsMobileCallHidden(true);
   }, [props.channelId]);

   useEffect(() => {
      if (!isMobileCallHidden) {
         setIsMobileControlHidden(false);
      }
   }, [isMobileCallHidden]);

   useBackHandler(BackHandlerId.CallOverlay, () => {
      if (isMobileOverlay && !isMobileCallHidden) {
         setIsMobileCallHidden(true);
         return true;
      }
   });

   useLayoutEffect(() => {
      const controller = new AbortController();
      const observer = new ResizeObserver(() => updateGridSize());
      if (gridViewportRef.current) {
         observer.observe(gridViewportRef.current);
      }

      window.addEventListener(
         "resize",
         () => {
            if (!gridRef.current) {
               return;
            }

            updateGridSize();

            // When we exit fullscreen, the element is still here.
            // Which we can use to detect we are exiting fullscreen and should not fiddle with the height
            if (!isResizable || document.fullscreenElement) {
               return;
            }

            const maxHeight = (window.innerHeight / 100) * maxHeightPercentage;
            if (gridRef.current.clientHeight > maxHeight) {
               setGridHeight(maxHeight);
            }
         },
         { signal: controller.signal },
      );

      document.addEventListener(
         "fullscreenchange",
         () => {
            updateGridSize();
         },
         { signal: controller.signal },
      );

      resizerRef.current?.addEventListener(
         "mousedown",
         () => {
            setIsResizing(true);
         },
         { signal: controller.signal },
      );

      return () => {
         controller.abort();
         observer.disconnect();
      };
   }, [isShown, maximizedSource, isMobileCallHidden, isMobile, isResizable]);

   useEffect(() => {
      if (maximizedSource && !mediaSources.some((source) => source.producerId === maximizedSource.producerId)) {
         setMaximizedSource(undefined);
      }

      if (popoutState.openMediaPopoutProducers.includes(maximizedSource?.producerId ?? "")) {
         setMaximizedSource(undefined);
      }
   }, [maximizedSource, mediaSources, popoutState]);

   useLayoutEffect(() => {
      updateGridSize();
   }, [tileCount, gridHeight, isLoading, maximizedSource, isOverlay, isMobile, isGridView, isMobileCallHidden]);

   useEffect(() => {
      const controller = new AbortController();
      if (isResizing) {
         document.addEventListener("mousemove", resize, {
            signal: controller.signal,
         });
         document.addEventListener("mouseup", stopResize, {
            signal: controller.signal,
         });
      }

      return () => {
         controller.abort();
      };
   }, [isResizing]);

   function resize(e: globalThis.MouseEvent) {
      if (!gridRef.current || !isResizing) {
         return;
      }

      const maxHeight = (window.innerHeight / 100) * maxHeightPercentage;

      const rect = gridRef.current.getBoundingClientRect();
      const newHeight = Math.min(Math.max(e.clientY - rect.top + 2, minHeight), maxHeight);
      setGridHeight(newHeight);
   }

   function stopResize() {
      setIsResizing(false);
   }

   function maximizeSource(producerId: string) {
      const foundSource = mediaSources.find(
         (x) => x.producerId === producerId && (x.kind === "stream_video" || x.kind === "camera" || x.kind === "stream_audio"),
      );

      if (foundSource) setMaximizedSource(maximizedSource ? undefined : foundSource);
   }

   function handleClick() {
      if (isMobile) {
         setIsMobileControlHidden((prev) => !prev);
      }
   }

   function handleHideCallClick(e: MouseEvent) {
      setIsMobileCallHidden(true);
      e.stopPropagation();
   }

   const updateGridSize = useEffectEvent(() => {
      if (!gridViewportRef.current || !gridContentRef.current) {
         return;
      }

      const contentStyle = getComputedStyle(gridContentRef.current);
      const width = Math.max(0, gridViewportRef.current.clientWidth - parseFloat(contentStyle.paddingLeft) - parseFloat(contentStyle.paddingRight));
      const height = Math.max(0, gridViewportRef.current.clientHeight - parseFloat(contentStyle.paddingTop) - parseFloat(contentStyle.paddingBottom));
      const nextSize = maximizedSource
         ? { elementWidth: width, elementHeight: height }
         : getVoiceGridLayout(tileCount, width, height, parseFloat(contentStyle.columnGap));

      setGridSize((previous) =>
         previous?.elementWidth === nextSize.elementWidth && previous.elementHeight === nextSize.elementHeight ? previous : nextSize,
      );
   });

   if (!user || !isShown) {
      return;
   }

   const mobileCallIndicator = isMobileOverlay && (
      <div className={clsx("fixed inset-x-3 top-20 z-20 transition-opacity", isMobileCallHidden ? "opacity-100" : "pointer-events-none opacity-0")}>
         <HuginnButton
            color="primary"
            className="ring-primary-300 relative flex w-full items-center p-1 px-2 text-white shadow-md ring"
            onClick={() => setIsMobileCallHidden(false)}
         >
            <div className="flex items-center gap-x-1">
               {thisVoiceStates.slice(0, 2).map((x) => (
                  <UserAvatar userId={x.userId} avatarHash={usersLookup[x.userId].avatar} hideStatus size={2} key={x.userId} />
               ))}

               {thisVoiceStates.length > 2 && (
                  <div className="bg-primary-800 flex size-8 items-center justify-center rounded-full text-sm">{thisVoiceStates.length - 2}</div>
               )}
            </div>
            <div className="absolute inset-x-0 text-center">In Call</div>
            <div className="ml-auto flex items-center gap-x-1">
               {voiceState.isCameraOn && <IconMingcuteCamera2Fill className="text-positive-300 size-5" />}
               {voiceState.isAudioMuted && <IconMingcuteMicOffFill className="text-negative-300 size-5" />}
               {voiceState.isAudioDeafened && <IconMingcuteVolumeOffFill className="text-negative-300 size-5" />}
            </div>
         </HuginnButton>
      </div>
   );

   const tileProps = {
      channelId: props.channelId,
      guildId: props.guildId,
      gridElementWidth: gridSize?.elementWidth ?? 0,
      gridElementHeight: gridSize?.elementHeight ?? 0,
      isConnected: isJoined,
      isResizing,
      isGridView,
      isMaximized: !!maximizedSource,
   };

   const call = (
      <div
         className={clsx(
            "group/wrapper flex flex-col select-none",
            isOverlay ? "bg-surface-deep fixed inset-0 z-997" : "bg-black/80",
            isResizable && "shadow-surface-void ring-primary-800 relative z-30 m-2 mb-0 shrink-0 rounded-xl shadow-2xl ring-2",
            isGuild && !isOverlay && "relative isolate min-h-0 flex-1",
            isMobileOverlay && "transition-all duration-200 data-closed:translate-y-full data-closed:scale-90 data-closed:blur-xl",
         )}
         ref={containerRef}
         onClick={handleClick}
      >
         {isResizable && <div ref={resizerRef} className="absolute inset-x-0 -bottom-1.5 z-20 h-3 cursor-ns-resize" />}

         {isMobile && (
            <div className="absolute inset-x-0 top-3 right-3 left-3 z-40 flex h-10 items-center gap-x-2">
               {isMobileOverlay && (
                  <HuginnButton
                     type="button"
                     color="surface-alt"
                     className="flex size-10 items-center justify-center rounded-full! text-white/70 shadow-lg transition-colors active:text-white"
                     onClick={handleHideCallClick}
                  >
                     <IconMingcuteDownFill className="size-6" />
                  </HuginnButton>
               )}
               {isJoined && <VoicePopoutStatus />}
               {isJoined && (
                  <div className="ml-auto flex gap-x-2" onClick={(event) => event.stopPropagation()}>
                     {voiceState.isCameraOn && <AndroidCameraFlipButton cameraSource={cameraSources[user.id]} />}
                     <AndroidAudioRouteSelect compact />
                  </div>
               )}
            </div>
         )}

         {isJoined && <VoicePopoutIndicator />}
         {isChildWindow() && !maximizedSource && (
            <div className="absolute top-3 left-3 z-20 size-7">
               <VoicePopoutStatus />
            </div>
         )}

         <div className="flex min-h-0 w-full flex-col" ref={gridRef} style={{ height: isResizable ? gridHeight : "100%" }}>
            <div
               ref={gridViewportRef}
               className={clsx(
                  "scroll-thin min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain",
                  isResizable && maximizedSource && "rounded-xl",
                  !maximizedSource && "scrollbar-gutter-both",
               )}
               style={{
                  maskImage:
                     !isLoading && !maximizedSource
                        ? "linear-gradient(to bottom, black calc(100% - 5rem), transparent calc(100% - 2.5rem))"
                        : undefined,
               }}
            >
               <div
                  ref={gridContentRef}
                  className={clsx(
                     "flex min-h-full w-full flex-wrap content-center items-center justify-center gap-x-3",
                     !maximizedSource && "px-5",
                     !maximizedSource && (isMobile ? "pt-16" : "pt-3"),
                     isGridView ? "gap-y-3" : "gap-y-12",
                     !maximizedSource && isGridView && (isLoading ? "pb-3" : "pb-23"),
                     !maximizedSource && !isGridView && (isLoading ? "pb-12" : "pb-32"),
                  )}
               >
                  {isJoined && popoutState.isPopoutOpen && !isChildWindow() ? (
                     <div className="text-text flex items-center justify-center text-center">Voice is popped out in another window</div>
                  ) : isLoading ? (
                     <HuginnLoadingIcon className="size-16" />
                  ) : thisVoiceStates.length === 0 ? (
                     <div className="text-text/70">No one is in voice.</div>
                  ) : (
                     <>
                        {streams.map((state) => (
                           <VoiceElement
                              {...tileProps}
                              type="stream"
                              key={`${state.userId}-stream`}
                              userId={state.userId}
                              mediaSource={streamVideoSources[state.userId] ?? streamAudioSources[state.userId]}
                              secondMediaSource={streamVideoSources[state.userId] && streamAudioSources[state.userId]}
                              voicePreference={voicePreferencesLookup[state.userId]}
                              voiceState={state}
                              onClick={isJoined ? maximizeSource : undefined}
                           />
                        ))}
                        {participants.map((state) => (
                           <VoiceElement
                              {...tileProps}
                              type="normal"
                              key={state.userId}
                              userId={state.userId}
                              mediaSource={cameraSources[state.userId] ?? microphoneSources[state.userId]}
                              secondMediaSource={cameraSources[state.userId] && microphoneSources[state.userId]}
                              voicePreference={voicePreferencesLookup[state.userId]}
                              voiceState={state}
                              isSpeaking={usersSpeakingLookup[state.userId]?.speaking}
                              onClick={isJoined && state.isCameraOn ? maximizeSource : undefined}
                           />
                        ))}
                        {ringing.map((userId) => (
                           <VoiceElement {...tileProps} type="normal" key={`${userId}-ringing`} userId={userId} isRinging />
                        ))}
                     </>
                  )}
               </div>
            </div>
         </div>
         {!isLoading && (!isJoining || isJoined) && (
            <VoiceControls
               isMobile={isMobile}
               isMobileControlsHidden={isMobileControlsHidden}
               show={showControls || !isGridView}
               isFullscreen={isFullscreen}
               isInVoice={isJoined}
               onJoin={join}
               mediaSources={mediaSources}
               onToggleFullscreen={toggleFullscreen}
            />
         )}
      </div>
   );

   if (isMobileOverlay) {
      return (
         <>
            {mobileCallIndicator}
            <Transition show={!isMobileCallHidden} appear>
               {call}
            </Transition>
         </>
      );
   }

   return call;
}
