import Tooltip from "@components/tooltip/Tooltip";
import UserAvatar from "@components/UserAvatar";
import { MessageContext } from "@contexts/MessageProvider";
import { useGuildMemberRoles, useUser } from "@hooks/api-hooks/userHooks";
import { useFullscreen } from "@hooks/useFullscreen";
import { useIsMobile } from "@hooks/useIsMobile";
import { useMessageRenderer } from "@hooks/useMessageRenderer";
import { useMessageWidths } from "@hooks/useMessageWidths";
import { useSwipeToReply } from "@hooks/useSwipeToReply";
import { getMessageSummary, clamp, hasFlag, MessageFlags, MessageType, type Snowflake } from "@huginnjs/shared";
import { getRoleColor } from "@lib/guild-roles";
import { useChannelStore } from "@stores/channelStore";
import { useContextMenu } from "@stores/contextMenuStore";
import { getMessageDraft } from "@stores/messageDraftStore";
import { useModals } from "@stores/modalsStore";
import { usePopover } from "@stores/popoverStore";
import { useThisUser } from "@stores/userStore";
import { useParams } from "@tanstack/react-router";
import clsx from "clsx";
import moment from "moment";
import { useContext, useMemo, useState, type RefObject } from "react";

import type { AppMessage, MessageErrorType, ProcessedAppMessage } from "@/types";

import AttachmentUploadProgress from "./AttachmentUploadProgress";
import GuildInvitePreview from "./GuildInvitePreview";
import { MessageActions } from "./MessageActions";
import MessageReactions from "./MessageReactions";

function hasSticker(message?: AppMessage) {
   if (!message) return false;
   return message.isPreview ? (message.stickers?.length ?? 0) > 0 : message.embeds.some((x) => x.type === "sticker");
}

function MessageAuthorName(props: { message: AppMessage; name: string | null }) {
   const { guildId, channelId } = useParams({ strict: false });

   if (!guildId || channelId !== props.message.channelId) return <span>{props.name}</span>;

   return <GuildAuthorName guildId={guildId} userId={props.message.authorId} name={props.name} />;
}

function GuildAuthorName(props: { guildId: Snowflake; userId: Snowflake; name: string | null }) {
   const roles = useGuildMemberRoles(props.guildId, props.userId);
   const color = getRoleColor(roles);

   return <span style={{ color }}>{props.name}</span>;
}

export default function DefaultMessage() {
   const { user } = useThisUser();
   const context = useContext(MessageContext);
   const { open, context: contextMenu } = useContextMenu("message");
   const { popover } = usePopover("expression");
   const { updateModals } = useModals();
   const { rootRef, extrasRef, reactionsRef, widths } = useMessageWidths({
      idPrefix: context.options?.idPrefix,
      message: context.message,
      lastMessage: context.lastMessage,
      nextMessage: context.nextMessage,
   });
   const { isFullscreen } = useFullscreen();
   const isMobile = useIsMobile();

   const [isHovering, setIsHovering] = useState(false);

   const formattedFullTime = useMemo(() => moment(context.message?.timestamp).format("DD.MM.YYYY HH:mm"), [context.message]);
   const formattedTime = useMemo(() => moment(context.message?.timestamp).format("HH:mm"), [context.message]);

   const author = useUser(context.message.authorId);
   const isSelf = author?.id === user?.id;

   const referencedMessage =
      (context.message.isPreview && context.message.referencedMessage) || (!context.message.isPreview && context.message.type === MessageType.REPLY)
         ? context.message.referencedMessage
         : undefined;

   const isLastAction = context.lastMessage?.isActionType === true;
   const isSticker = hasSticker(context.message);
   const isSeparate =
      context.message.hasNewAuthor ||
      context.message.hasNewMinute ||
      context.message.hasNewDate ||
      context.message.isReplyType ||
      isSticker !== hasSticker(context.lastMessage);
   const isEditing = context.message.isEditing;
   const isReplying = context.message.isReplying;
   const isJumpHighlighted = context.message.isJumpHighlighted;
   const isEdited = !context.message.isPreview && context.message.editedTimestamp !== null;
   const isPreview = context.message.isPreview;
   const error = isPreview ? context.message.error : undefined;
   const nextError = context.nextMessage?.isPreview ? context.nextMessage.error : undefined;
   const isNextPreview = context.nextMessage?.isPreview;
   const isNextSeparate =
      isSticker !== hasSticker(context.nextMessage) ||
      !context.nextMessage ||
      context.nextMessage?.hasNewAuthor ||
      context.nextMessage?.hasNewMinute ||
      context.nextMessage?.hasNewDate ||
      context.nextMessage?.isActionType ||
      context.nextMessage?.isReplyType;
   const hasReactions = !context.message.isPreview && context.message.reactions !== undefined && context.message.reactions.length > 0;
   const hasLastReactions =
      !context.lastMessage?.isPreview && context.lastMessage?.reactions !== undefined && context.lastMessage?.reactions.length > 0;

   const isNewDate = context.message.hasNewDate || !context.lastMessage || context.message.hasNewDate;
   const isUnread = context.message.isUnread;
   const isMentioned = context.message.isMentioned;

   const hasContext =
      (contextMenu?.isOpen && contextMenu.contextData?.message.id === context.message.id) ||
      (popover?.isOpen && popover.data?.messageId === context.message.id);

   const { swipeX, isReplyReady, touchHandlers } = useSwipeToReply(() =>
      getMessageDraft(context.message.channelId).getState().setReplyTarget(context.message),
   );

   return (
      <div
         ref={rootRef}
         onMouseEnter={() => setIsHovering(true)}
         onMouseLeave={() => setIsHovering(false)}
         {...touchHandlers}
         onContextMenu={
            isMobile && isFullscreen ? undefined : context.options?.disableContextMenu ? undefined : (e) => open({ message: context.message }, e)
         }
         data-context={hasContext === true ? true : undefined}
         data-swipe={swipeX !== 0 ? true : undefined}
         className={clsx(
            "group relative flex flex-col items-start rounded-r-lg py-2 pr-0 select-none lg:select-auto",
            !context.options?.equalPadding ? "pl-4" : "py-2.5! pl-2.5",
            swipeX === 0 ? "transition-[transform,color] duration-150" : "transition-colors",
            !context.options?.hideBackground &&
               (isEditing || isReplying || isJumpHighlighted
                  ? isEditing
                     ? "bg-positive-900/30"
                     : "bg-caution-900/30"
                  : isMentioned
                    ? "bg-primary-900/50 hover:bg-primary-900/70 active:bg-primary-900/70 data-context:bg-primary-900/70 data-swipe:bg-primary-900/70"
                    : "hover:bg-surface-alt/70 active:bg-surface-alt/70 data-context:bg-surface-alt/70 data-swipe:bg-surface-alt/70"),
            isJumpHighlighted && "animate-pulse",
            // (isSeparate || isLastAction) && "rounded-tr-lg",
            // isNextSeparate && "rounded-br-lg",
            !isSeparate && !isLastAction && "py-0!",
            hasReactions && "pb-2!",
            !isNextSeparate && "pb-0",
            !context.options?.equalPadding && isSeparate && !isNewDate && !isUnread && "mt-1.5",
         )}
         style={{ transform: `translateX(${swipeX}px)` }}
      >
         <div
            className={clsx(
               "absolute inset-y-0 -right-16 flex items-center justify-center transition-all",
               isReplyReady ? "scale-100 opacity-100" : "scale-0 opacity-0",
            )}
         >
            <div className="bg-surface-alt rounded-full p-1">
               <IconMingcuteCornerUpLeftLine className="text-caution-300 size-5" />
            </div>
         </div>
         <div
            className={clsx(
               "absolute inset-y-0 left-0 h-full transition-all",
               isEditing || isReplying || isJumpHighlighted || isMentioned ? "w-1" : "w-0",
               isEditing && "bg-positive-500",
               (isReplying || isJumpHighlighted) && "bg-caution-500",
               isMentioned && "bg-primary-500",
            )}
         ></div>
         {(referencedMessage !== undefined || isSeparate || isLastAction) && (
            <div className="flex w-full items-start gap-x-2 pr-2">
               <div className="min-w-0 flex-1">
                  {referencedMessage !== undefined && (
                     <ReplyRenderer referencedMessage={referencedMessage} onClick={context.onReferencedMessageClick} />
                  )}
                  {(isSeparate || isLastAction) && (
                     <div className={clsx("flex w-full items-center gap-x-2", !context.options?.hideActions && "min-h-8.5")}>
                        <button
                           type="button"
                           className="shrink-0 cursor-pointer rounded-full"
                           onClick={() => updateModals({ userProfile: { isOpen: true, userId: context.message.authorId } })}
                        >
                           <UserAvatar userId={context.message.authorId} avatarHash={author?.avatar} size={1.75} hovered={isHovering} />
                        </button>
                        <button
                           type="button"
                           className="text-text cursor-pointer truncate text-sm hover:[&>span]:underline"
                           onClick={() => updateModals({ userProfile: { isOpen: true, userId: context.message.authorId } })}
                        >
                           <MessageAuthorName message={context.message} name={author.displayName} />
                        </button>
                        {!context.message.isPreview &&
                        context.message.flags &&
                        hasFlag(context.message.flags, MessageFlags.SUPPRESS_NOTIFICATIONS) ? (
                           <IconMingcuteNotificationOffFill className="text-text size-4 shrink-0" />
                        ) : null}
                        <div className="text-text/70 shrink-0 text-xs">{formattedFullTime}</div>
                     </div>
                  )}
               </div>
               {(isSeparate || isLastAction) && !context.message.isPreview && !context.options?.hideActions && (
                  <MessageActions message={context.message} />
               )}
            </div>
         )}
         <div className={clsx("flex w-full items-start font-light text-white", (isSeparate || isLastAction) && "mt-2")}>
            <DefaultRenderer
               isNextSeparate={isNextSeparate}
               isSticker={isSticker}
               isSelf={isSelf}
               isSeparate={isSeparate}
               isUnread={isUnread}
               isLastAction={isLastAction}
               isPreview={isPreview}
               isNextPreview={isNextPreview}
               isEdited={isEdited}
               extrasRef={extrasRef}
               error={error}
               nextError={nextError}
               hasReactions={hasReactions}
               hasLastReactions={hasLastReactions}
               widths={widths}
            />
            {!isSeparate && !isLastAction && (
               <div className="flex shrink-0 self-stretch pr-2 select-none">
                  {/* Limit the top offset to the space remaining below the 34px controls. */}
                  <div className="relative flex h-8.5 items-center gap-x-2 lg:top-[clamp(0px,calc(100%-2.125rem),0.5rem)]">
                     <div
                        className={clsx(
                           "text-text/70 px-1.5 py-1.5 text-xs transition-opacity group-hover:opacity-100 group-data-context:opacity-100 lg:bg-transparent lg:p-0",
                           isMobile ? "opacity-100" : "opacity-0",
                        )}
                     >
                        {formattedTime}
                     </div>
                     {!context.message.isPreview && !context.options?.hideActions && <MessageActions message={context.message} />}
                  </div>
               </div>
            )}
         </div>
         {!context.message.isPreview && (
            <MessageReactions
               message={context.message}
               messageWidth={widths.width}
               ref={reactionsRef}
               disabled={context.options?.disableReactions}
               isSticker={isSticker}
            />
         )}
      </div>
   );
}

function ReplyRenderer(props: { referencedMessage: AppMessage | null; onClick?: (messageId: Snowflake) => void }) {
   if (props.referencedMessage === null) {
      return (
         <div className="flex w-full items-center gap-x-1 pl-2 select-none">
            <IconMingcuteCornerUpRightLine className="size-7 shrink-0 text-white/50" />
            <div className="mb-2 text-xs text-white/50 italic">Original message was deleted</div>
         </div>
      );
   }

   if (props.referencedMessage.isPreview) {
      return null;
   }

   return <ResolvedReplyRenderer referencedMessage={props.referencedMessage} onClick={props.onClick} />;
}

function ResolvedReplyRenderer(props: { referencedMessage: ProcessedAppMessage; onClick?: (messageId: Snowflake) => void }) {
   const message = useMemo<ProcessedAppMessage>(
      () => ({
         ...props.referencedMessage,
         content: getMessageSummary(props.referencedMessage)
            .replaceAll("\n", " ")
            .replaceAll(/```(?:\S*)?/g, "`"),
      }),
      [props.referencedMessage],
   );

   const hasAttachmentsOrEmbeds =
      ("attachments" in props.referencedMessage && props.referencedMessage.attachments.length !== 0) ||
      ("embeds" in props.referencedMessage && props.referencedMessage.embeds.length !== 0);
   const isVoiceMessage = hasFlag(props.referencedMessage.flags ?? 0, MessageFlags.VOICE_MESSAGE);

   const { children } = useMessageRenderer(message, ["attachment", "code", "embed"], true, true);
   const user = useUser(props.referencedMessage.authorId);

   function handleClick() {
      props.onClick?.(props.referencedMessage.id);
   }

   if (!user) return;

   return (
      <div className="group/reply flex w-full cursor-pointer items-center gap-x-1 pr-2 pl-2 select-none" onClick={handleClick}>
         <IconMingcuteCornerUpRightLine className="size-7 shrink-0 text-white/50 transition-colors group-hover/reply:text-white" />
         <div className="mb-2 flex items-center gap-x-2 overflow-hidden">
            <div className="flex items-center gap-x-1.5 text-nowrap">
               <UserAvatar userId={user.id} avatarHash={user.avatar} size={1.25} hideStatus />
               <div className="text-text/80 text-xs">
                  <MessageAuthorName message={message} name={user.displayName} />
               </div>
            </div>
            {message.content && <div className="overflow-hidden text-sm text-white">{children}</div>}
            {isVoiceMessage ? (
               <IconMingcuteMicFill className="shrink-0 text-white" />
            ) : (
               hasAttachmentsOrEmbeds && <IconMingcutePhotoAlbum2Fill className="shrink-0 text-white" />
            )}
         </div>
      </div>
   );
}

function DefaultRenderer(props: {
   widths: { width: number; lastWidth: number; nextWidth: number; reactionsWidth: number };
   isSelf: boolean;
   isUnread: boolean;
   isSeparate: boolean;
   isNextPreview?: boolean;
   isNextSeparate: boolean;
   isLastAction: boolean;
   isSticker: boolean;
   isPreview: boolean;
   isEdited?: boolean;
   hasReactions: boolean;
   hasLastReactions?: boolean;
   error?: MessageErrorType;
   nextError?: MessageErrorType;
   extrasRef: RefObject<HTMLDivElement | null>;
}) {
   const { messageUploadProgresses } = useChannelStore();
   const context = useContext(MessageContext);
   const progress = useMemo(() => messageUploadProgresses.find((x) => x.messageId === context.message.id), [messageUploadProgresses]);
   const { children, inviteCodes } = useMessageRenderer(context.message);

   function handleRetry() {
      if (!context.message.isPreview) return;
      context.onRetrySendMessage?.(context.message);
   }

   return (
      <div
         className={clsx(
            "group relative w-full min-w-0 px-2.5 py-1.5 font-normal wrap-anywhere whitespace-break-spaces text-white",
            props.isPreview && props.error === undefined && "text-white/50",
         )}
      >
         <div className="absolute inset-y-0 right-0 flex w-full">
            <div style={{ width: `${props.widths.width + 20}px` }} className="shrink-0">
               <div
                  className={clsx(
                     "pointer-events-none z-0 h-full w-full [transition:box-shadow_150ms,border-radius_200ms] group-hover:shadow-sm",
                     props.isSticker
                        ? "bg-transparent"
                        : props.error === undefined && props.isPreview
                          ? "bg-surface"
                          : props.error !== undefined
                            ? "bg-negative-700"
                            : props.isSelf
                              ? "bg-primary-800"
                              : "bg-surface",
                     props.isUnread && !props.isSeparate && "rounded-t-none!",
                     (props.isSeparate || props.isLastAction || props.hasLastReactions) && "rounded-t-xl!",
                     props.isNextSeparate && !props.hasReactions && "rounded-b-xl!",
                  )}
                  style={{
                     borderBottomRightRadius: props.hasReactions
                        ? clamp((props.widths.width + 20 - props.widths.reactionsWidth) / 2, 0, 12)
                        : clamp((props.widths.width - props.widths.nextWidth) / 2, 0, 12),
                     borderTopRightRadius: `${clamp((props.widths.width - props.widths.lastWidth) / 2, 0, 12)}px`,
                  }}
               >
                  {!props.isSticker && !props.isSeparate && props.widths.lastWidth > props.widths.width && !props.hasLastReactions && (
                     <div className="absolute top-0 h-10 w-10 overflow-hidden" style={{ left: props.widths.width + 20 }}>
                        <div
                           className={clsx(
                              "h-full w-full overflow-hidden transition-all duration-200",
                              props.error !== undefined
                                 ? "[box-shadow:0_-20px_0_0_var(--tcolor-negative-700)]"
                                 : props.isSelf
                                   ? "[box-shadow:0_-20px_0_0_var(--tcolor-primary-800)]"
                                   : "[box-shadow:0_-20px_0_0_var(--tcolor-surface)]",
                           )}
                           style={{
                              borderTopLeftRadius:
                                 props.isPreview && props.error === undefined
                                    ? "0px"
                                    : `${clamp((props.widths.lastWidth - props.widths.width) / 2, 0, 12)}px`,
                           }}
                        />
                     </div>
                  )}
               </div>
               {!props.isSticker && !props.isNextSeparate && props.widths.nextWidth > props.widths.width && !props.hasReactions && (
                  <div className="absolute bottom-0 h-10 w-10 overflow-hidden" style={{ left: props.widths.width + 20 }}>
                     <div
                        className={clsx(
                           "h-full w-full overflow-hidden transition-all duration-200",
                           props.error !== undefined
                              ? "[box-shadow:0_20px_0_0_var(--tcolor-negative-700)]"
                              : props.isSelf
                                ? "[box-shadow:0_20px_0_0_var(--tcolor-primary-800)]"
                                : "[box-shadow:0_20px_0_0_var(--tcolor-surface)]",
                        )}
                        style={{
                           borderBottomLeftRadius:
                              props.isNextPreview && props.nextError === undefined
                                 ? "0px"
                                 : `${clamp((props.widths.nextWidth - props.widths.width) / 2, 0, 12)}px`,
                        }}
                     />
                  </div>
               )}
            </div>
            {(props.isEdited || props.error !== undefined) && (
               <div className="z-20 flex shrink-0 items-center gap-x-1 px-2" ref={props.extrasRef}>
                  {props.error !== undefined && (
                     <div className="flex h-full items-center justify-center">
                        <Tooltip>
                           <Tooltip.Trigger
                              className="bg-caution-500 hover:bg-caution-700 active:bg-caution-700 rounded-md p-1 transition-colors"
                              onClick={handleRetry}
                           >
                              <IconMingcuteRefreshAnticlockwise1Line className="size-5" />
                           </Tooltip.Trigger>
                           <Tooltip.Content>Retry</Tooltip.Content>
                        </Tooltip>
                     </div>
                  )}

                  {props.isEdited && (
                     <div className="flex shrink-0 items-center gap-x-1">
                        {props.isEdited && <div className="text-xs text-white/50">(edited)</div>}
                     </div>
                  )}
               </div>
            )}
         </div>

         <div
            id={`${(context.options?.idPrefix ?? "") + context.message.id}_inner`}
            className="relative z-10"
            style={{ width: `calc(100% - ${props.extrasRef.current?.offsetWidth ?? 10}px)` }}
         >
            {progress !== undefined && props.isPreview ? <AttachmentUploadProgress progress={progress} /> : children}
            {inviteCodes.map((code) => (
               <GuildInvitePreview key={code} code={code} />
            ))}
         </div>
      </div>
   );
}
