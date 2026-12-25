import { CONSTANTS, type GatewayMemberListGroup } from "@huginnjs/shared";
import { applyMemberListUpdate, subscribeToMemberList } from "@lib/channel-member-list";
import { useClient } from "@stores/clientStore";
import { replaceEqualDeep } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const RETRY_INTERVAL_MS = 3000;
const MAX_RETRIES = 3;
const WINDOW_SIZE = CONSTANTS.GATEWAY_MEMBER_LIST_RANGE_SIZE;
const MAX_WINDOW_SIZE = WINDOW_SIZE * CONSTANTS.GATEWAY_MEMBER_LIST_RANGE_LIMIT;

export function useChannelMemberList(guildId: string, channelId: string, listId: string) {
   const client = useClient();
   const parentRef = useRef<HTMLDivElement>(null);
   const subscription = useRef<ReturnType<typeof subscribeToMemberList> | null>(null);
   const [list, setList] = useState<ReturnType<typeof applyMemberListUpdate>>();

   const headers = useMemo(() => {
      const indexes = new Map<number, GatewayMemberListGroup>();
      let index = 0;
      for (const group of list?.groups ?? []) {
         indexes.set(index, group);
         index += group.count + 1;
      }
      return indexes;
   }, [list?.groups]);

   // Changing the key function invalidates cached sizes when headers move without changing the row count.
   const getItemKey = useCallback((index: number) => headers.get(index)?.id ?? index, [headers]);
   const virtualizer = useVirtualizer({
      count: list?.count ?? WINDOW_SIZE,
      getScrollElement: () => parentRef.current,
      getItemKey,
      estimateSize: (index) => (headers.has(index) ? 36 : 48),
      paddingEnd: 8,
      overscan: 5,
      isScrollingResetDelay: 300,
   });

   // Read the height here so React Compiler cannot cache it by the stable virtualizer reference.
   const totalSize = virtualizer.getTotalSize();
   const items = virtualizer.getVirtualItems();
   const first = items[0]?.index ?? 0;
   const last = items.at(-1)?.index ?? first;

   const isScrolling = virtualizer.isScrolling;
   const start = Math.floor(first / WINDOW_SIZE) * WINDOW_SIZE;
   const end = Math.min((Math.floor(last / WINDOW_SIZE) + 1) * WINDOW_SIZE, start + MAX_WINDOW_SIZE) - 1;

   useEffect(() => {
      if (!client) return;

      const current = subscribeToMemberList(client.gateway, {
         guildId,
         channelId,
         listId,
         range: [0, WINDOW_SIZE - 1],
         update(data, range) {
            setList((previous) => {
               const next = applyMemberListUpdate(previous?.rows ?? new Map(), data, range);
               // Reuse the layout when only the subscribed window changes.
               return { ...next, groups: replaceEqualDeep(previous?.groups, next.groups) };
            });
         },
         clear() {
            // Keep the virtual scroll height while recovering the current window.
            setList((previous) => previous && { ...previous, rows: new Map() });
         },
      });
      subscription.current = current;

      return () => {
         subscription.current = null;
         current.unsubscribe();
      };
   }, [client, guildId, channelId, listId]);

   useEffect(() => {
      if (isScrolling) return;

      subscription.current?.setRange([start, end]);
   }, [client, isScrolling, start, end]);

   const missing = items.some((item) => !list?.rows.has(item.index));
   useEffect(() => {
      if (!client || isScrolling || !missing) return;

      let retries = 0;
      const interval = window.setInterval(() => {
         subscription.current?.refresh();
         retries++;
         if (retries >= MAX_RETRIES) window.clearInterval(interval);
      }, RETRY_INTERVAL_MS);

      return () => window.clearInterval(interval);
   }, [client, isScrolling, start, end, missing]);

   return { parentRef, totalSize, items, list, headers };
}
