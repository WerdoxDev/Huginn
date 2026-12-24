import { CONSTANTS, type GatewayMemberListGroup } from "@huginnjs/shared";
import { applyMemberListUpdate, subscribeToMemberList } from "@lib/channel-member-list";
import { useClient } from "@stores/clientStore";
import { replaceEqualDeep } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const WINDOW_SIZE = CONSTANTS.GATEWAY_MEMBER_LIST_RANGE_SIZE;
const STEP = Math.floor(WINDOW_SIZE / 4);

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
   });

   // Read the height here so React Compiler cannot cache it by the stable virtualizer reference.
   const totalSize = virtualizer.getTotalSize();
   const items = virtualizer.getVirtualItems();
   const first = items[0]?.index ?? 0;
   const last = items.at(-1)?.index ?? first;
   // Advance in blocks so small scrolls stay within the prefetched window.
   const offset = Math.max(Math.floor(first / STEP) * STEP - STEP, last - WINDOW_SIZE + 1);
   const start = Math.max(0, Math.min(offset, (list?.count ?? WINDOW_SIZE) - WINDOW_SIZE));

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
      subscription.current?.setRange([start, start + WINDOW_SIZE - 1]);
   }, [client, start]);

   const missing = items.some((item) => !list?.rows.has(item.index));
   useEffect(() => {
      if (!client || !missing) return;

      // Allow an in-flight SYNC to fill holes before requesting the same window again.
      const timeout = setTimeout(() => subscription.current?.refresh(), list ? 500 : 3000);
      return () => clearTimeout(timeout);
   }, [client, start, missing, list]);

   return { parentRef, totalSize, items, list, headers };
}
