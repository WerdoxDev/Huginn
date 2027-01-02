import EmojiImg from "@components/EmojiImg";
import { useAddReaction } from "@hooks/mutations/useAddReaction";
import { useDeleteMessage } from "@hooks/mutations/useDeleteMessage";
import { usePinMessage } from "@hooks/mutations/usePinMessage";
import { useUnpinMessage } from "@hooks/mutations/useUnpinMessage";
import { useOpen } from "@hooks/useOpen";
import { useRecentEmojis } from "@hooks/useRecentEmojis";
import { createMessageLink } from "@huginnjs/shared";
import { deleteAppMessage } from "@lib/query-utils";
import { getMessageDraft } from "@stores/messageDraftStore";
import { clientStore } from "@stores/clientStoreState";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { usePopover } from "@stores/popoverStore";
import { useThisUser } from "@stores/userStore";
import { useHuginnWindow } from "@stores/windowStore";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import ContextMenu from "./ContextMenu";
import { GifSaveContextMenuItem } from "./GifContextMenu";
import { StickerSaveContextMenuItem } from "./StickerContextMenu";

export default function MessageContextMenu() {
   const { data, close } = useContextMenu("message");
   const { toggle: toggleExpression } = usePopover("expression");
   const { openUrl } = useOpen();
   const { showError } = useModals();
   const queryClient = useQueryClient();
   const { user } = useThisUser();
   const deleteMessageMutation = useDeleteMessage();
   const pinMessageMutation = usePinMessage();
   const unpinMessageMutation = useUnpinMessage();
   const addReactionMutation = useAddReaction();
   const { recentEmojis, addRecentEmoji } = useRecentEmojis();
   const huginnWindow = useHuginnWindow();

   const isAuthor = useMemo(() => data?.message.authorId === user?.id, [user, data]);
   const isPinned = useMemo(() => data?.message.isPreview === false && data.message.pinned, [data]);
   const isPinning = pinMessageMutation.isPending || unpinMessageMutation.isPending;

   async function copyMessageLink() {
      if (!data || data.message.isPreview) return;

      try {
         const webOrigin = clientStore.getState().urls?.webOrigin;
         if (!webOrigin) throw new Error("Missing web app origin");
         await navigator.clipboard.writeText(createMessageLink(webOrigin, data.message.channelId, data.message.id));
      } catch (error) {
         console.error(error);
         showError("Failed to copy message link");
      }
   }

   async function copyImage() {
      const img = data?.imgElement;
      if (!img) return;

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) return;

      context.drawImage(img, 0, 0);

      try {
         const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
         if (!blob) throw new Error("Could not create an image blob");

         await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      } catch (error) {
         console.error(error);
         showError("Failed to copy image");
      }
   }

   async function getMediaBlob() {
      if (!data?.mediaUrl) throw new Error("Missing media URL");

      const response = await fetch(data.mediaUrl);
      if (!response.ok) throw new Error(`Failed to fetch media: ${response.status}`);

      return response.blob();
   }

   function getMediaFilename(kind: "image" | "video") {
      if (data?.mediaFilename) return data.mediaFilename;

      try {
         const filename = decodeURIComponent(new URL(data?.mediaUrl ?? "").pathname.split("/").pop() ?? "");
         if (filename) return filename;
      } catch {
         // Use a generic filename below.
      }

      return kind;
   }

   async function saveMedia(kind: "image" | "video") {
      if (!data?.mediaUrl) return;

      if (huginnWindow.environment === "desktop") {
         return await window.electronAPI.downloadMedia(data?.mediaUrl ?? "", getMediaFilename(kind));
      }

      try {
         const blob = await getMediaBlob();
         const url = URL.createObjectURL(blob);
         const anchor = document.createElement("a");
         anchor.href = url;
         anchor.download = getMediaFilename(kind);
         document.body.append(anchor);
         anchor.click();
         anchor.remove();
         window.setTimeout(() => URL.revokeObjectURL(url), 0);
      } catch (error) {
         console.error(error);
         showError(`Failed to save ${kind}`);
      }
   }

   function deleteMessage() {
      if (deleteMessageMutation.isPending || !data) return;

      if (data.message.isPreview) {
         deleteAppMessage(queryClient, data.message.channelId, data.message.id);
         return;
      }

      deleteMessageMutation.mutate({
         channelId: data.message.channelId,
         messageId: data.message.id,
      });
   }

   function togglePin() {
      if (!data) return;

      if (isPinned) {
         if (unpinMessageMutation.isPending) return;

         unpinMessageMutation.mutate({
            channelId: data.message.channelId,
            messageId: data.message.id,
         });

         return;
      }

      if (pinMessageMutation.isPending) return;

      pinMessageMutation.mutate({
         channelId: data.message.channelId,
         messageId: data.message.id,
      });
   }

   function handleReply() {
      if (!data) return;
      close();
      getMessageDraft(data.message.channelId).getState().setReplyTarget(data.message);
   }

   function handleEmojiSelect(slug: string, unicode?: string) {
      if (!unicode || !data) return;

      close();
      addRecentEmoji(slug);
      addReactionMutation.mutate({
         channelId: data.message.channelId,
         messageId: data.message.id,
         emojiId: null,
         emojiName: unicode,
      });
   }

   if (!data) return;

   return (
      <>
         {recentEmojis.length !== 0 && (
            <div className="mb-2 flex w-full items-center justify-between">
               {recentEmojis.slice(0, 6).map((emoji) => (
                  <button
                     key={emoji.slugs[0]}
                     className="hover:bg-surface-alt active:bg-surface-alt bg-surface-deep shrink-0 cursor-pointer rounded p-3 outline-none lg:p-1.5"
                     onClick={() => handleEmojiSelect(emoji.slugs[0], emoji.unicode)}
                  >
                     <EmojiImg unicode={emoji.unicode} className="size-6 lg:size-5.5" />
                  </button>
               ))}
            </div>
         )}
         <ContextMenu.Item label="Add Reaction" onClick={(e) => toggleExpression(e, { type: "emoji", onEmojiSelect: handleEmojiSelect })}>
            <IconMingcuteEmoji2Fill />
         </ContextMenu.Item>
         {isAuthor && !data.message.isPreview && (
            <ContextMenu.Item label="Edit Message" onClick={() => getMessageDraft(data.message.channelId).getState().startEdit(data.message)}>
               <IconMingcuteEdit2Fill />
            </ContextMenu.Item>
         )}
         {!data.message.isPreview && (
            <>
               <ContextMenu.Item label="Reply" onClick={handleReply}>
                  <IconMingcuteCornerUpLeftFill />
               </ContextMenu.Item>
               <ContextMenu.Divider />
            </>
         )}
         <ContextMenu.Item skipLoading label="Copy Text" onClick={() => navigator.clipboard.writeText(data.message.content)}>
            <IconMingcuteCopy2Fill />
         </ContextMenu.Item>
         <ContextMenu.Item skipLoading label="Copy Message Link" onClick={copyMessageLink} disabled={data.message.isPreview}>
            <IconMingcuteLink2Fill />
         </ContextMenu.Item>
         {!data.message.isPreview && (
            <ContextMenu.Item label={isPinned ? "Unpin Message" : "Pin Message"} onClick={togglePin} disabled={isPinning}>
               <IconMingcutePinFill />
            </ContextMenu.Item>
         )}
         {isAuthor && (
            <>
               <ContextMenu.Divider />
               <ContextMenu.Item color="negative" label="Delete Message" onClick={deleteMessage}>
                  <IconMingcuteDelete3Fill />
               </ContextMenu.Item>
            </>
         )}
         {data.imgElement && (
            <>
               <ContextMenu.Divider />
               <ContextMenu.Item label="Copy Image" onClick={copyImage} />
               <ContextMenu.Item
                  label="Copy Image Link"
                  onClick={() => navigator.clipboard.writeText(data.mediaUrl ?? data.imgElement?.currentSrc ?? "")}
               />
               <ContextMenu.Item label="Save Image" onClick={() => saveMedia("image")} />
            </>
         )}
         {data.videoElement && (
            <>
               <ContextMenu.Divider />
               <ContextMenu.Item
                  label="Copy Video Link"
                  onClick={() => navigator.clipboard.writeText(data.mediaUrl ?? data.videoElement?.currentSrc ?? "")}
               />
               <ContextMenu.Item label="Save Video" onClick={() => saveMedia("video")} />
            </>
         )}
         {data.gif && (
            <>
               <ContextMenu.Divider />
               <GifSaveContextMenuItem gif={data.gif} />
            </>
         )}
         {data.sticker && (
            <>
               <ContextMenu.Divider />
               <StickerSaveContextMenuItem sticker={data.sticker} />
            </>
         )}
         {data.url && (
            <>
               <ContextMenu.Divider />
               <ContextMenu.Item label="Copy Link" onClick={() => navigator.clipboard.writeText(data.url ?? "")} />
               <ContextMenu.Item label="Open Link" onClick={() => openUrl(data.url ?? "")} />
            </>
         )}
         <ContextMenu.Divider />
         <ContextMenu.Item label="Copy Message ID" onClick={() => navigator.clipboard.writeText(data.message.id)}>
            <IconMingcuteIdcardFill />
         </ContextMenu.Item>
      </>
   );
}
