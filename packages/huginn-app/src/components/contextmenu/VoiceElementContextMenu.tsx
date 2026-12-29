import type { HMediaKind } from "@huginnjs/shared";

import { useVoiceSnapshot } from "@hooks/voice/useMediaSources";
import { useVoiceUtils } from "@hooks/voice/useVoiceUtils";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { useMemo } from "react";

import ContextMenu from "./ContextMenu";
import VoiceVolumeControls from "./VoiceVolumeControls";

export default function VoiceElementContextMenu() {
   const { data } = useContextMenu("voice_element");
   const { consumeStream, unconsumeStream, openMediaPopout } = useVoiceUtils();
   const { updateModals } = useModals();
   const { popoutState } = useVoiceSnapshot();

   const mediaSources = useMemo(
      () =>
         [data?.mediaSource, data?.secondMediaSource].filter(
            (x) => x && (["microphone", "stream_audio", "stream_video", "camera"] as HMediaKind[]).includes(x.kind),
         ),
      [data?.mediaSource, data?.secondMediaSource],
   );

   const hasAudio = useMemo(() => mediaSources.some((x) => x?.kind === "stream_audio" && x.type === "consuming"), [mediaSources]);
   const isConsuming = useMemo(() => mediaSources.every((x) => x?.type === "consuming"), [mediaSources]);

   function popoutStream() {
      const mediaSource = mediaSources.find((x) => x?.kind === "stream_audio" || x?.kind === "stream_video" || x?.kind === "camera");
      if (!mediaSource) return;
      openMediaPopout(mediaSource);
   }

   async function consume() {
      if (!data) {
         return;
      }

      await consumeStream(data.user.id, data.guildId, data.channelId);
   }

   async function unconsume() {
      if (!data) {
         return;
      }

      await unconsumeStream(data.user.id);
   }

   if (!data) return null;

   return (
      <>
         <ContextMenu.Item
            label="View Profile"
            onClick={() => {
               updateModals({ userProfile: { isOpen: true, userId: data.user.id } });
            }}
         />
         {mediaSources.some(
            (x) =>
               (x?.kind === "stream_audio" || x?.kind === "stream_video" || x?.kind === "camera") &&
               !popoutState.openMediaPopoutProducers.includes(x.producerId ?? ""),
         ) && (
            <>
               <ContextMenu.Divider />
               <ContextMenu.Item
                  label={"Popout " + (mediaSources.some((x) => x?.kind === "stream_video" || x?.kind === "stream_audio") ? "Stream" : "Camera")}
                  onClick={popoutStream}
               >
                  <IconMingcuteLayoutBottomOpenFill />
               </ContextMenu.Item>
            </>
         )}
         {mediaSources.some((x) => x?.kind === "microphone") && <VoiceVolumeControls key={data.user.id} userId={data.user.id} />}
         {mediaSources.some((x) => x?.kind === "stream_video" || x?.kind === "stream_audio") && (
            <>
               {isConsuming ? (
                  <>
                     <ContextMenu.Item
                        label={mediaSources.some((x) => x?.kind === "stream_video") ? "Stop Watching" : "Stop Listening"}
                        color="negative"
                        onClick={unconsume}
                     />
                  </>
               ) : (
                  <ContextMenu.Item label={mediaSources.some((x) => x?.kind === "stream_video") ? "Watch" : "Listen"} onClick={consume} />
               )}
               {hasAudio && <VoiceVolumeControls key={data.user.id} userId={data.user.id} stream />}
            </>
         )}
      </>
   );
}
