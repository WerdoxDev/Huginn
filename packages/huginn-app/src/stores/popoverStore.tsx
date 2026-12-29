import type { APIExpression, APIRole, Overwrite, Snowflake } from "@huginnjs/shared";

import { createContext, type MouseEvent, type ReactNode, useEffect } from "react";
import { createStore, useStore } from "zustand";
import { combine } from "zustand/middleware";

import type { PopoverStateProps } from "@/types";

type StoreType = ReturnType<typeof initialStore>;

const initialStore = () => ({
   expression: undefined as
      | PopoverStateProps<{
           type: "full" | "emoji";
           onEmojiSelect?: (slug: string, unicode?: string) => void;
           onGifSelect?: (gif: APIExpression) => void;
           onStickerSelect?: (sticker: APIExpression) => void;
           messageId?: Snowflake;
           activeTab?: "emoji" | "gif" | "sticker";
        }>
      | undefined,
   pinned_messages: undefined as PopoverStateProps<{ channelId: Snowflake }> | undefined,
   overwrite_picker: undefined as
      | PopoverStateProps<{
           guildId: Snowflake;
           roles: APIRole[];
           targets: Overwrite[];
           onAdd: (target: Overwrite) => void;
        }>
      | undefined,
   color_picker: undefined as PopoverStateProps<{ id: string; color?: string | null; onChange?: (color: string) => void }> | undefined,
});

const store = createStore(
   combine(initialStore(), (set) => ({
      update: (type: keyof StoreType, value: StoreType[typeof type] | ((prev: StoreType[typeof type]) => StoreType[typeof type])) =>
         set((state) => ({
            [type]: typeof value === "function" ? (value as (prev: (typeof state)[typeof type]) => (typeof state)[typeof type])(state[type]) : value,
         })),
   })),
);

const PopoverContext = createContext<typeof store>({} as typeof store);

export function PopoverProvider(props: { children?: ReactNode }) {
   return <PopoverContext.Provider value={store}>{props.children}</PopoverContext.Provider>;
}

export function usePopover<T extends keyof StoreType>(type: T) {
   const hookStore = useStore(store);

   useEffect(() => {}, [hookStore[type]]);

   function open(e: MouseEvent<HTMLElement>, data?: NonNullable<StoreType[T]>["data"]) {
      e.preventDefault();
      e.stopPropagation();
      const boundingRect = e.currentTarget.getBoundingClientRect();
      hookStore.update(type, { isOpen: true, data, position: [boundingRect.x, boundingRect.y] } as StoreType[T]);
   }

   function close() {
      hookStore.update(type, (prev) => ({ ...prev, isOpen: false }));
   }

   function setData(data: NonNullable<StoreType[T]>["data"]) {
      hookStore.update(type, (prev) => ({ ...prev, data }) as StoreType[T]);
   }

   function toggle(e: MouseEvent<HTMLElement>, data?: NonNullable<StoreType[T]>["data"]) {
      e.preventDefault();
      e.stopPropagation();
      const boundingRect = e.currentTarget.getBoundingClientRect();
      hookStore.update(
         type,
         (prev) =>
            ({
               isOpen: !prev?.isOpen,
               data,
               position: [boundingRect.x, boundingRect.y],
            }) as StoreType[T],
      );
   }

   return {
      open,
      close,
      toggle,
      setData,
      popover: hookStore[type] as StoreType[T],
   };
}

export function usePopovers() {
   return useStore(store);
}
