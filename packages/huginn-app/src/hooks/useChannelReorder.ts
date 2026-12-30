import { type APIGuildChannel, type APIPatchGuildChannelPositionJSONBody, ChannelType } from "@huginnjs/shared";
import { useClient } from "@stores/clientStore";
import { useMutation } from "@tanstack/react-query";
import { type KeyboardEvent, type MouseEvent, type PointerEvent, useEffect, useRef, useState } from "react";

import { useErrorHandler } from "./useErrorHandler";

type Destination = { parentId: string | null; index: number };

function findDestination(list: HTMLElement, channel: APIGuildChannel, y: number) {
   const category = channel.type === ChannelType.GUILD_CATEGORY;
   const rows = list.querySelectorAll<HTMLElement>(category ? "[data-category]" : "[data-channel], [data-heading]");
   let parentId = null;
   let index = 0;
   let line = 0;

   // Category moves measure the whole section. Channel moves treat its heading as the start of a new list.
   for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (!rect.height) continue;
      if (y < rect.top + rect.height / 2) {
         line = rect.top;
         break;
      }

      line = rect.bottom;
      if (row.dataset.heading) {
         parentId = row.dataset.heading;
         index = 0;
      } else if ((row.dataset.category ?? row.dataset.channel) !== channel.id) {
         index++;
      }
   }

   return { parentId, index, line: line - list.getBoundingClientRect().top + list.scrollTop };
}

export function useChannelReorder(
   guildId: string,
   channelGroups: { categories: APIGuildChannel[]; groups: Map<string | null, APIGuildChannel[]>; accessible: Set<string> },
   canManage: (channel: APIGuildChannel) => boolean,
) {
   const { categories, groups, accessible } = channelGroups;
   const client = useClient();
   const handleError = useErrorHandler();
   const listRef = useRef<HTMLDivElement>(null);
   const gesture = useRef<{ pointerId: number; x: number; y: number; readyAt: number } | null>(null);
   const suppressClick = useRef(false);
   const [drag, setDrag] = useState<{ id: string; target?: Destination & { line: number } }>();
   const reorder = useMutation({
      mutationKey: ["reorder-guild-channel", guildId],
      mutationFn: (moves: APIPatchGuildChannelPositionJSONBody) => client!.guilds.reorderChannels(guildId, moves),
      onError: handleError,
   });

   function getMoves(channel: APIGuildChannel, { parentId, index }: Destination) {
      const category = channel.type === ChannelType.GUILD_CATEGORY;
      const siblings = category ? categories : (groups.get(parentId) ?? []);
      const from = siblings.findIndex((item) => item.id === channel.id);
      if (from === index || index < 0) return;
      if (from === -1 && parentId !== null && !accessible.has(parentId)) return;

      const ordered = siblings.slice();
      if (from !== -1) ordered.splice(from, 1);
      if (index > ordered.length) return;
      ordered.splice(index, 0, channel);

      // Reuse existing slots within a list. For a new child, shift only siblings that need room.
      const moves: APIPatchGuildChannelPositionJSONBody = [];
      let previous = -1;
      for (const [i, item] of ordered.entries()) {
         const relocating = from === -1 && item === channel;
         const slot = from === -1 ? item.position : siblings[i].position;
         const position = relocating ? previous + 1 : Math.max(previous + 1, slot);
         previous = position;
         if (!relocating && position === item.position) continue;
         if (!canManage(item)) return;

         moves.push(relocating ? { id: item.id, position, parentId } : { id: item.id, position });
      }

      return moves;
   }

   useEffect(() => {
      const list = listRef.current;
      if (!list) return;

      // Allow normal swipes until a press has been held long enough to drag.
      function onTouchMove(event: TouchEvent) {
         if (!gesture.current) return;
         if (performance.now() < gesture.current.readyAt) {
            gesture.current = null;
            return;
         }

         if (event.cancelable) event.preventDefault();
         event.stopPropagation();
      }

      list.addEventListener("touchmove", onTouchMove, { passive: false });
      return () => list.removeEventListener("touchmove", onTouchMove);
   }, []);

   function rowProps(channel: APIGuildChannel) {
      return {
         onPointerDown(event: PointerEvent<HTMLDivElement>) {
            if (event.button !== 0 || !event.isPrimary) return;
            suppressClick.current = false;

            // Capture on the link or button so an ordinary click still reaches it. Leave row actions alone.
            const control = event.currentTarget.firstElementChild;
            if (reorder.isPending || !control?.contains(event.target as Node)) return;

            control.setPointerCapture(event.pointerId);
            gesture.current = {
               pointerId: event.pointerId,
               x: event.clientX,
               y: event.clientY,
               readyAt: event.pointerType === "touch" ? performance.now() + 250 : 0,
            };
         },
         onPointerMove(event: PointerEvent<HTMLDivElement>) {
            const list = listRef.current;
            const start = gesture.current;
            if (!list || start?.pointerId !== event.pointerId || performance.now() < start.readyAt) return;

            const { clientX, clientY } = event;
            if (!drag) {
               if (Math.hypot(clientX - start.x, clientY - start.y) < 5) return;
               suppressClick.current = true;
               setDrag({ id: channel.id });
            }

            const bounds = list.getBoundingClientRect();
            if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) {
               if (drag?.target) setDrag({ id: channel.id });
               return;
            }

            if (clientY < bounds.top + 20) list.scrollTop -= 8;
            else if (clientY > bounds.bottom - 20) list.scrollTop += 8;

            const target = findDestination(list, channel, clientY);
            if (drag?.target && target.line === drag.target.line && target.index === drag.target.index && target.parentId === drag.target.parentId)
               return;
            if (getMoves(channel, target)) setDrag({ id: channel.id, target });
            else if (drag?.target) setDrag({ id: channel.id });
         },
         onPointerUp(event: PointerEvent<HTMLDivElement>) {
            if (gesture.current?.pointerId !== event.pointerId) return;
            gesture.current = null;
            setDrag(undefined);

            if (!drag?.target) return;
            const moves = getMoves(channel, drag.target);
            if (moves) reorder.mutate(moves);
         },
         onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
            if (gesture.current?.pointerId !== event.pointerId) return;
            gesture.current = null;
            setDrag(undefined);
         },
         onClickCapture(event: MouseEvent<HTMLDivElement>) {
            if (!suppressClick.current || event.detail === 0) return;
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
         },
         onKeyDownCapture(event: KeyboardEvent<HTMLDivElement>) {
            if (reorder.isPending || event.target !== event.currentTarget.firstElementChild || !event.altKey) return;
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            event.stopPropagation();

            const category = channel.type === ChannelType.GUILD_CATEGORY;
            const parentId = category ? null : channel.parentId;
            const siblings = category ? categories : (groups.get(parentId) ?? []);
            const from = siblings.findIndex((item) => item.id === channel.id);
            const moves = getMoves(channel, { parentId, index: from + (event.key === "ArrowUp" ? -1 : 1) });
            if (moves) reorder.mutate(moves);
         },
      };
   }

   return { listRef, drag, rowProps };
}
