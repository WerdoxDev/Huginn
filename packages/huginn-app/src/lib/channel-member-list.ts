import type { HuginnClient } from "@huginnjs/api";
import type { GatewayGuildMemberListUpdateData, GatewayMemberListItem, GatewayMemberListRange, Snowflake } from "@huginnjs/shared";

import { CONSTANTS, GatewayOperations } from "@huginnjs/shared";

type MemberWindow = {
   guildId: Snowflake;
   channelId: Snowflake;
   listId: string;
   range: GatewayMemberListRange;
   update: (data: GatewayGuildMemberListUpdateData, range: GatewayMemberListRange) => void;
   clear: () => void;
};

type Gateway = HuginnClient["gateway"];
const subscriptions = new WeakMap<Gateway, ReturnType<typeof createSubscriptions>>();

export function subscribeToMemberList(gateway: Gateway, view: MemberWindow) {
   let current = subscriptions.get(gateway);
   if (!current) {
      current = createSubscriptions(gateway);
      subscriptions.set(gateway, current);
   }
   return current.subscribe(view);
}

function createSubscriptions(gateway: Gateway) {
   const windows = new Set<MemberWindow>();
   const pending = new Set<Snowflake>();
   let sequence: number | undefined;

   // Opcode 37 replaces every channel window in the guild, including those owned by other views.
   function send(guildId: Snowflake) {
      if (gateway.status !== "authenticated") {
         pending.add(guildId);
         return;
      }

      const channels: Record<Snowflake, GatewayMemberListRange[]> = {};
      for (const view of windows) {
         if (view.guildId !== guildId) continue;

         const ranges = (channels[view.channelId] ??= []);
         // A single view can straddle multiple gateway ranges.
         const size = CONSTANTS.GATEWAY_MEMBER_LIST_RANGE_SIZE;
         for (let start = view.range[0]; start <= view.range[1]; start += size) {
            if (!ranges.some(([index]) => index === start)) ranges.push([start, start + size - 1]);
         }
      }

      pending.delete(guildId);
      gateway.updateGuildSubscriptions({ subscriptions: { [guildId]: { typing: true, channels } } });
   }

   function releaseIfIdle() {
      if (windows.size || pending.size) return;

      unlisten();
      subscriptions.delete(gateway);
   }

   const unlisten = gateway.listen("message", (payload) => {
      if (payload.op !== GatewayOperations.DISPATCH) return;

      const gap = sequence !== undefined && payload.s !== undefined && payload.s !== sequence + 1;
      sequence = payload.s ?? sequence;

      if (payload.t === "ready" || gap) {
         if (payload.t === "ready") pending.clear();
         for (const view of windows) {
            view.clear();
            pending.add(view.guildId);
         }
      }

      // On resume the server syncs retained windows. Only changes made offline need sending.
      if (payload.t === "resumed" || payload.t === "ready" || gap) {
         for (const guildId of pending) send(guildId);
         releaseIfIdle();
         return;
      }

      if (payload.t !== "guild_member_list_update") return;
      for (const view of windows) {
         if (view.guildId === payload.d.guildId && view.listId === payload.d.id) view.update(payload.d, view.range);
      }
   });

   return {
      subscribe(view: MemberWindow) {
         windows.add(view);
         send(view.guildId);

         return {
            setRange(range: GatewayMemberListRange) {
               if (view.range[0] === range[0] && view.range[1] === range[1]) return;

               view.range = range;
               send(view.guildId);
            },
            refresh() {
               send(view.guildId);
            },
            unsubscribe() {
               windows.delete(view);
               send(view.guildId);
               releaseIfIdle();
            },
         };
      },
   };
}

export function getUpdatedMembers(data: GatewayGuildMemberListUpdateData) {
   const members: Extract<GatewayMemberListItem, { member: unknown }>["member"][] = [];
   for (const op of data.ops) {
      const items = op.op === "SYNC" ? op.items : "item" in op ? [op.item] : [];
      for (const item of items) {
         if ("member" in item) members.push(item.member);
      }
   }
   return members;
}

type MemberListRow = Extract<GatewayMemberListItem, { group: unknown }> | { userId: Snowflake };

function toRow(item: GatewayMemberListItem): MemberListRow {
   return "member" in item ? { userId: item.member.user.id } : item;
}

export function applyMemberListUpdate(
   previous: Map<number, MemberListRow>,
   data: GatewayGuildMemberListUpdateData,
   range: GatewayMemberListRange,
) {
   let rows = new Map(previous);
   for (const op of data.ops) {
      switch (op.op) {
         case "SYNC":
         case "INVALIDATE": {
            const [start, end] = op.range;
            for (const index of rows.keys()) {
               if (index >= start && index <= end) rows.delete(index);
            }
            if (op.op === "SYNC") op.items.forEach((item, offset) => rows.set(start + offset, toRow(item)));
            break;
         }
         case "UPDATE":
            rows.set(op.index, toRow(op.item));
            break;
         case "INSERT":
         case "DELETE": {
            const shifted = new Map<number, MemberListRow>();
            for (const [index, item] of rows) {
               if (index < op.index) shifted.set(index, item);
               else if (op.op === "INSERT") shifted.set(index + 1, item);
               else if (index > op.index) shifted.set(index - 1, item);
            }
            if (op.op === "INSERT") shifted.set(op.index, toRow(op.item));
            rows = shifted;
            break;
         }
      }
   }

   const count = data.memberCount + data.groups.length;
   for (const index of rows.keys()) {
      if (index < range[0] || index > range[1] || index >= count) rows.delete(index);
   }
   return { rows, count, groups: data.groups };
}
