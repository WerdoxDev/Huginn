import type { KeyboardEvent } from "react";
import type { Descendant, TextUnitAdjustment } from "slate";

import { useEditMessage } from "@hooks/mutations/useEditMessage";
import { useSendMessage } from "@hooks/mutations/useSendMessage";
import { useSendTyping } from "@hooks/mutations/useSendTyping";
import { MessageFlags, MessageType, type APIExpression } from "@huginnjs/shared";
import Inset from "@lib/capacitor/inset-plugin";
import { createPreviewMessage } from "@lib/query-utils";
import { serializeSlate } from "@lib/utils";
import { useClient } from "@stores/clientStore";
import { getMessageDraft } from "@stores/messageDraftStore";
import { useThisUser } from "@stores/userStore";
import { useHuginnWindow } from "@stores/windowStore";
import { useQueryClient } from "@tanstack/react-query";
import { usePostHog } from "posthog-js/react";
import { useEffect, useEffectEvent, useState } from "react";
import { Editor, type NodeEntry, Range, Element, Transforms, Point, type BaseSelection, Text } from "slate";
import { ReactEditor } from "slate-react";
import { useStore } from "zustand";

import type { AppMessage, AppAttachment } from "@/types";

import { useIsMobile } from "./useIsMobile";

const INTERCEPT_ELEMENT_TYPES = ["emoji", "mention"];

function isWorthyKeyEvent(event: globalThis.KeyboardEvent) {
   if (event.key.includes("Shift") || event.key.includes("Control") || event.key.includes("Alt") || event.key.includes("Meta") || event.ctrlKey) {
      return false;
   }
   return true;
}

export function useMessageBoxActions(options: {
   channelId: string;
   editor: Editor;
   decorate: (entry: NodeEntry) => Range[];
   messages: AppMessage[];
   attachments: AppAttachment[];
   clearAttachments: () => void;
   autocompleteKeyIntercept: (event: KeyboardEvent) => boolean;
}) {
   const { channelId } = options;
   const queryClient = useQueryClient();
   const client = useClient();
   const { user } = useThisUser();
   const draft = getMessageDraft(channelId);
   const { edit, replyTarget, setReplyTarget, startEdit, cancelEdit, setValue, value } = useStore(draft);
   const currentEditingMessageId = edit?.messageId;
   const currentReply = edit ? undefined : replyTarget;
   const currentReplyingMessageId = currentReply?.id;
   const posthog = usePostHog();
   const isMobile = useIsMobile();
   const huginnWindow = useHuginnWindow();

   const sendMessageMutation = useSendMessage();
   const editMessageMutation = useEditMessage();
   const { reset: resetTyping, mutate: sendTypingMutate } = useSendTyping();

   const [initialValue] = useState<Descendant[]>(() => edit?.value ?? (value.length ? value : [{ type: "paragraph", children: [{ text: "" }] }]));
   const content = serializeSlate(edit?.value ?? value).trim();

   function clearEditor() {
      options.editor.delete({
         at: {
            anchor: Editor.start(options.editor, []),
            focus: Editor.end(options.editor, []),
         },
      });
   }

   const submitMessage = useEffectEvent((flags: MessageFlags, attachments?: AppAttachment[]) => {
      if (currentEditingMessageId) {
         editMessage();
      } else {
         // const flags: MessageFlags = MessageFlags.NONE;
         sendMessage(flags, attachments);
      }
   });

   function sendExpression(kind: "gifs" | "stickers", media: APIExpression) {
      if (!user || !client) return;

      const nonce = client.generateNonce();
      const previewMessage = createPreviewMessage(queryClient, {
         authorId: user.id,
         channelId,
         content: "",
         nonce,
         flags: MessageFlags.NONE,
         replyTarget: currentReply,
      });

      sendMessageMutation.mutate({
         previewMessage: { ...previewMessage, [kind]: [media] },
      });

      if (currentReplyingMessageId) setReplyTarget();

      resetTyping();
      options.clearAttachments();
      clearEditor();
   }

   function sendMessage(flags: MessageFlags, attachmentOverride?: AppAttachment[]) {
      const isDetachedAttachmentSubmission = attachmentOverride !== undefined;
      const attachments = attachmentOverride ?? options.attachments;
      const messageContent = isDetachedAttachmentSubmission ? "" : content;
      if (isEditorEmpty() && attachments.length === 0) return;

      if (!messageContent && !attachments.length) return;
      if (!user || !client) return;

      posthog.capture("message:send", {
         has_attachments: attachments.length > 0,
         attachment_count: attachments.length,
         is_reply: !!currentReplyingMessageId,
      });

      const nonce = client.generateNonce();
      const previewMessage = createPreviewMessage(queryClient, {
         authorId: user.id,
         channelId,
         content: messageContent,
         nonce,
         flags,
         attachments,
         replyTarget: currentReply,
      });

      sendMessageMutation.mutate({
         previewMessage,
      });

      if (currentReplyingMessageId) setReplyTarget();

      if (!isDetachedAttachmentSubmission) {
         resetTyping();
         options.clearAttachments();
         clearEditor();
      }
   }

   function insertEmoji(slug: string) {
      options.editor.insertText(slug);
      options.editor.insertText(" ");
      ReactEditor.focus(options.editor);
   }

   function editMessage() {
      const content = serializeSlate(options.editor.children).trim();
      if (!content || !currentEditingMessageId || isEditorEmpty()) return;

      posthog.capture("message:edited");
      editMessageMutation.mutate({
         channelId,
         messageId: currentEditingMessageId,
         content,
      });

      cancelEdit();
   }

   function isEditorEmpty() {
      const editorNodes = [
         ...options.editor.nodes({
            at: { anchor: options.editor.start([]), focus: options.editor.end([]) },
            match: (x) => (Text.isText(x) && x.text !== "") || (Element.isElement(x) && INTERCEPT_ELEMENT_TYPES.includes(x.type)),
         }),
      ];

      return editorNodes.length === 0;
   }

   function toggleMarkAtSelection(markType: "bold" | "italic" | "underline") {
      if (!options.editor.selection) return;

      const mark = markType === "bold" ? "**" : markType === "italic" ? "*" : markType === "underline" ? "__" : "";
      const markLength = mark.length;
      const path = options.editor.selection.anchor.path;
      const nodeAtSelection = options.editor.leaf(options.editor.selection);

      for (const node of options.editor.nodes({ at: options.editor.selection, mode: "lowest" })) {
         const decoration = options
            .decorate(node)
            .find((x) => (x.bold && markType === "bold") || (x.italic && markType === "italic") || (x.underline && markType === "underline"));

         const startOffset = Math.min(options.editor.selection.anchor.offset, options.editor.selection.focus.offset);
         const endOffset = Math.max(options.editor.selection.anchor.offset, options.editor.selection.focus.offset);

         if (!decoration) {
            options.editor.insertText(mark, { at: { offset: startOffset, path: path } });

            options.editor.insertText(mark, { at: { offset: endOffset + markLength, path: path } });
            options.editor.select({
               anchor: { offset: startOffset + markLength, path: path },
               focus: { offset: endOffset + markLength, path: path },
            });
            return;
         }

         const nodeText = nodeAtSelection[0].text;
         const actualText = nodeText.slice(startOffset, endOffset);
         const guessText = nodeText.slice(Math.max(startOffset - markLength, 0), endOffset + markLength);
         if (guessText === `${mark}${actualText}${mark}`) {
            options.editor.delete({
               at: {
                  anchor: { offset: startOffset - markLength, path: path },
                  focus: { offset: startOffset, path: path },
               },
            });
            options.editor.delete({
               at: {
                  anchor: { offset: endOffset - markLength, path: path },
                  focus: { offset: endOffset, path: path },
               },
            });
            return;
         }
      }
   }

   function checkIsRTL(editor: Editor) {
      const { selection } = editor;
      if (!selection) return false;

      const [parentElement] = editor.node(selection.focus, { depth: 1 });
      const domNode = ReactEditor.toDOMNode(editor, parentElement);

      const isRTL = domNode.dir === "rtl";
      return isRTL;
   }

   function resolveInterceptNavigation(
      event: KeyboardEvent,
      requireShift?: boolean,
   ): { targetPoint: Point; isExtendingLeft: boolean; selection: BaseSelection } | null {
      if (requireShift && !event.shiftKey) return null;
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return null;

      const { selection } = options.editor;
      if (!selection) return null;

      const isRTL = checkIsRTL(options.editor);
      const isExtendingLeft = event.key === (isRTL ? "ArrowRight" : "ArrowLeft");

      const adjacent = isExtendingLeft
         ? Editor.before(options.editor, selection.focus, { unit: "block" })
         : Editor.after(options.editor, selection.focus, { unit: "block" });
      if (!adjacent) return null;

      const [, path] = Editor.node(options.editor, adjacent);

      try {
         const [parentNode, parentPath] = Editor.parent(options.editor, path);
         if (Element.isElement(parentNode) && INTERCEPT_ELEMENT_TYPES.includes(parentNode.type)) {
            // Verify the cursor is immediately adjacent to the intercept boundary,
            // not somewhere further away inside the same block.
            const interceptEdgePoint = isExtendingLeft
               ? Editor.after(options.editor, parentPath, { unit: "block" })
               : Editor.before(options.editor, parentPath, { unit: "block" });

            if (!interceptEdgePoint || !Point.equals(selection.focus, interceptEdgePoint)) {
               return null;
            }

            const targetPoint = isExtendingLeft
               ? Editor.before(options.editor, parentPath, { unit: "block" })
               : Editor.after(options.editor, parentPath, { unit: "block" });

            if (!targetPoint) return null;

            return { targetPoint, isExtendingLeft, selection };
         }
      } catch {
         return null;
      }

      return null;
   }

   function skipInterceptElementOnArrowNavigation(event: KeyboardEvent) {
      if (event.shiftKey) return; // let the other handler take shift+arrow
      const result = resolveInterceptNavigation(event);
      if (!result) return;

      event.preventDefault();
      Transforms.select(options.editor, result.targetPoint); // collapses to target
   }

   function isIntercept(editor: Editor, node: any) {
      return Element.isElement(node) && editor.isVoid(node) && INTERCEPT_ELEMENT_TYPES.includes(node.type);
   }

   function getNextBoundary(editor: Editor, from: Point, unit: TextUnitAdjustment): Point | undefined {
      let nextWord = Editor.after(options.editor, from, { unit });
      if (nextWord) {
         const [parentNode] = Editor.parent(options.editor, nextWord);
         if (isIntercept(editor, parentNode)) nextWord = Editor.after(options.editor, nextWord, { unit });
      }

      const nextInterceptEntry = Editor.nodes(options.editor, {
         at: [],
         match: (n) => Element.isElement(n) && INTERCEPT_ELEMENT_TYPES.includes(n.type),
      });

      let nearestInterceptStart: Point | null = null;

      for (const [, path] of nextInterceptEntry) {
         const before = Editor.before(options.editor, path);
         if (!before) continue;

         if (Point.isAfter(before, from)) {
            nearestInterceptStart = before;
            break;
         }
      }

      if (!nearestInterceptStart) return nextWord;
      if (!nextWord) return nearestInterceptStart;

      return Point.isBefore(nearestInterceptStart, nextWord) ? nearestInterceptStart : nextWord;
   }

   function getPreviousBoundary(editor: Editor, from: Point, unit: TextUnitAdjustment): Point | undefined {
      let previousWord = Editor.before(options.editor, from, { unit });
      if (previousWord) {
         const [parentNode] = Editor.parent(options.editor, previousWord);
         if (isIntercept(editor, parentNode)) {
            previousWord = Editor.before(options.editor, previousWord, { unit });
         }
      }

      const previousInterceptEntry = Editor.nodes(options.editor, {
         at: [],
         match: (n) => Element.isElement(n) && INTERCEPT_ELEMENT_TYPES.includes(n.type),
         reverse: true,
      });

      let nearestInterceptEnd: Point | null = null;

      for (const [, path] of previousInterceptEntry) {
         const after = Editor.after(options.editor, path);
         if (!after) continue;

         if (Point.isBefore(after, from)) {
            nearestInterceptEnd = after;
            break;
         }
      }

      if (!nearestInterceptEnd) return previousWord;
      if (!previousWord) return nearestInterceptEnd;

      return Point.isAfter(nearestInterceptEnd, previousWord) ? nearestInterceptEnd : previousWord;
   }

   function interceptArrowNavigation(event: KeyboardEvent, unit: TextUnitAdjustment) {
      const isRTL = checkIsRTL(options.editor);
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const isMovingRight = event.key === (!isRTL ? "ArrowRight" : "ArrowLeft");

      const { selection } = options.editor;
      if (!selection) return;

      const boundary = isMovingRight
         ? getNextBoundary(options.editor, selection.focus, unit)
         : getPreviousBoundary(options.editor, selection.focus, unit);
      if (boundary) {
         event.preventDefault();

         if (event.shiftKey) {
            Transforms.select(options.editor, { anchor: selection.anchor, focus: boundary });
         } else {
            Transforms.select(options.editor, boundary);
         }
      }
   }

   function handleMessageShortcut(event: KeyboardEvent | globalThis.KeyboardEvent) {
      if (event.key !== "ArrowUp" || event.altKey || event.metaKey) return false;

      // reply on shift up arrow
      if (event.shiftKey && event.ctrlKey) {
         if (currentEditingMessageId) return false;

         const lastReplyableMessage = options.messages.findLast(
            (x) =>
               !x.isPreview &&
               (x.type === MessageType.DEFAULT || x.type === MessageType.REPLY) &&
               (!currentReplyingMessageId || x.id < currentReplyingMessageId),
         );
         if (!lastReplyableMessage) return false;

         setReplyTarget(lastReplyableMessage);
      }
      // edit on up arrow
      else {
         if (!isEditorEmpty()) return false;

         const lastEditableMessage = options.messages.findLast(
            (x) => x.authorId === user?.id && !x.isPreview && (x.type === MessageType.DEFAULT || x.type === MessageType.REPLY),
         );
         if (lastEditableMessage) startEdit(lastEditableMessage);
      }

      event.preventDefault();
      return true;
   }

   function onEditorKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey) {
         interceptArrowNavigation(event, "word");
      } else if (event.shiftKey) interceptArrowNavigation(event, "character");
      else if (options.editor.selection && Range.isCollapsed(options.editor.selection)) skipInterceptElementOnArrowNavigation(event);

      if (options.autocompleteKeyIntercept(event) === true) {
         event.preventDefault();
         return;
      }

      if (handleMessageShortcut(event)) return;
      if (!event.shiftKey && event.code === "Enter" && !isMobile) {
         submitMessage(MessageFlags.NONE);
         event.preventDefault();
      }
      if (event.ctrlKey && event.key === "b" && options.editor.selection) toggleMarkAtSelection("bold");
      if (event.ctrlKey && event.key === "i" && options.editor.selection) toggleMarkAtSelection("italic");
      if (event.ctrlKey && event.key === "u" && options.editor.selection) toggleMarkAtSelection("underline");
      if (event.key === "Escape") options.clearAttachments();
      sendTypingMutate(event, { channelId });
   }

   // Escape key handler for canceling edit/reply
   useEffect(() => {
      const controller = new AbortController();

      window.addEventListener(
         "keydown",
         (e) => {
            if (e.key === "Escape") {
               if (currentEditingMessageId) cancelEdit();
               if (currentReplyingMessageId) setReplyTarget();
            }

            const isPortalOpen = !!document.querySelector("[data-base-ui-portal]");
            const isInputFocused = document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName);

            if (!isInputFocused && !isPortalOpen && !ReactEditor.isFocused(options.editor) && isWorthyKeyEvent(e)) {
               options.editor.select(options.editor.end([]));
               ReactEditor.focus(options.editor);

               handleMessageShortcut(e);
            }
         },
         { signal: controller.signal },
      );

      return () => controller.abort();
   }, [currentEditingMessageId, currentReplyingMessageId, options.messages, user?.id]);

   // Focus editor when replying or editing
   useEffect(() => {
      if (!currentReplyingMessageId && !currentEditingMessageId) return;
      ReactEditor.focus(options.editor);

      if (huginnWindow.environment === "android") {
         Inset.show();
      }
   }, [currentReplyingMessageId, currentEditingMessageId, huginnWindow.environment]);

   return {
      content,
      sendGif: (gif: APIExpression) => sendExpression("gifs", gif),
      sendSticker: (sticker: APIExpression) => sendExpression("stickers", sticker),
      submitMessage,
      insertEmoji,
      cancelEditMessage: cancelEdit,
      cancelReplyMessage: () => setReplyTarget(),
      onEditorKeyDown,
      onEditorChange: setValue,
      initialValue,
      currentEditingMessageId,
      currentReply,
   };
}
