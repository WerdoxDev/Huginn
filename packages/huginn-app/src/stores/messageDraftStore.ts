import type { Snowflake } from "@huginnjs/shared";
import type { Descendant } from "slate";

import { createStore } from "zustand";
import { combine } from "zustand/middleware";

import type { AppAttachment, AppMessage } from "@/types";

function createMessageDraftStore() {
   return createStore(
      combine(
         {
            value: [] as Descendant[],
            attachments: [] as AppAttachment[],
            replyTarget: undefined as AppMessage | undefined,
            edit: undefined as { messageId: Snowflake; value: Descendant[] } | undefined,
         },
         (set, get) => ({
            setReplyTarget: (replyTarget?: AppMessage) => set({ replyTarget, edit: undefined }),
            startEdit: (message: AppMessage) => {
               if (get().edit?.messageId === message.id) return;

               const value: Descendant[] = message.content
                  .trim()
                  .split("\n")
                  .map((text) => ({ type: "paragraph", children: [{ text }] }));
               set({ edit: { messageId: message.id, value } });
            },
            cancelEdit: () => set({ edit: undefined }),
            setValue: (value: Descendant[]) => set((state) => (state.edit ? { edit: { ...state.edit, value } } : { value })),
            setAttachments: (update: (current: AppAttachment[]) => AppAttachment[]) => set((state) => ({ attachments: update(state.attachments) })),
         }),
      ),
   );
}

// Each composer keeps its own store so late file previews still reach the originating channel.
const drafts = new Map<Snowflake, ReturnType<typeof createMessageDraftStore>>();

export function getMessageDraft(channelId: Snowflake) {
   let draft = drafts.get(channelId);
   if (!draft) {
      draft = createMessageDraftStore();
      drafts.set(channelId, draft);
   }
   return draft;
}

export function clearMessageDrafts() {
   drafts.clear();
}
