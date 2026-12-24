import { isValidId } from "@huginn/backend-shared/database";
import {
   CONSTANTS,
   type GatewayGuildSubscriptionsBulkData,
   type GatewayMemberListItem,
   type GatewayMemberListOp,
   type GatewayMemberListRange,
   GatewayOperations,
   type Snowflake,
} from "@huginnjs/shared";

import type { ChannelMemberList } from "./channel-member-list";
import type { ChannelMemberListManager, ChannelMemberListReference } from "./channel-member-list-manager";
import type { ClientSession } from "./client-session";
import type { PresenceManager } from "./presence-manager";

type ChannelWindow = {
   ranges: GatewayMemberListRange[];
   reference?: ChannelMemberListReference;
};

function isRecord(value: unknown) {
   return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidRange(range: GatewayMemberListRange) {
   if (!Array.isArray(range) || range.length !== 2) return false;

   const [start, end] = range;
   if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) return false;
   return end - start + 1 <= CONSTANTS.GATEWAY_MEMBER_LIST_RANGE_SIZE;
}

export class ChannelMemberListSubscriptions {
   private readonly guilds = new Map<Snowflake, Map<Snowflake, ChannelWindow>>();

   public constructor(
      private readonly session: ClientSession,
      private readonly manager: ChannelMemberListManager,
      private readonly presenceManager: PresenceManager,
   ) {}

   public async update(data: GatewayGuildSubscriptionsBulkData) {
      if (!isRecord(data?.subscriptions)) return;

      const subscriptions = Object.entries(data.subscriptions);
      if (subscriptions.length > CONSTANTS.GATEWAY_SUBSCRIPTION_GUILD_LIMIT) return;

      // Validate the entire replacement before releasing any active windows.
      const replacements = new Map<Snowflake, Map<Snowflake, ChannelWindow>>();
      for (const [guildId, subscription] of subscriptions) {
         if (!isValidId(guildId) || !isRecord(subscription) || !this.session.isSubscribed(guildId)) return;

         const { channels, typing } = subscription;
         if (typing !== undefined && typeof typing !== "boolean") return;
         if (channels === undefined) continue;
         if (!isRecord(channels) || Object.keys(channels).length > CONSTANTS.GATEWAY_MEMBER_LIST_CHANNEL_LIMIT) return;

         const windows = new Map<Snowflake, ChannelWindow>();
         for (const [channelId, ranges] of Object.entries(channels)) {
            if (!isValidId(channelId) || !Array.isArray(ranges) || ranges.length > CONSTANTS.GATEWAY_MEMBER_LIST_RANGE_LIMIT) return;
            if (!ranges.every(isValidRange)) return;
            if (!ranges.length) continue;

            windows.set(channelId, { ranges, reference: this.guilds.get(guildId)?.get(channelId)?.reference });
         }
         replacements.set(guildId, windows);
      }

      let channels = 0;
      let rows = 0;
      for (const windows of new Map([...this.guilds, ...replacements]).values()) {
         channels += windows.size;
         for (const { ranges } of windows.values()) {
            for (const [start, end] of ranges) rows += end - start + 1;
         }
      }
      if (channels > CONSTANTS.GATEWAY_MEMBER_LIST_CHANNEL_LIMIT || rows > CONSTANTS.GATEWAY_MEMBER_LIST_ROW_LIMIT) return;

      for (const [guildId, { typing }] of subscriptions) {
         if (typing !== undefined) this.session.setGuildTyping(guildId, typing);
      }
      for (const [guildId, windows] of replacements) {
         for (const channelId of this.guilds.get(guildId)?.keys() ?? []) {
            if (!windows.has(channelId)) this.removeChannel(guildId, channelId);
         }
         if (windows.size) this.guilds.set(guildId, windows);
      }

      for (const guildId of replacements.keys()) await this.syncGuild(guildId);
   }

   public removeChannel(guildId: Snowflake, channelId: Snowflake) {
      const windows = this.guilds.get(guildId);
      const reference = windows?.get(channelId)?.reference;
      if (reference) this.manager.release(reference);

      windows?.delete(channelId);
      if (!windows?.size) this.guilds.delete(guildId);
   }

   public removeGuild(guildId: Snowflake) {
      for (const channelId of this.guilds.get(guildId)?.keys() ?? []) this.removeChannel(guildId, channelId);
   }

   public clear() {
      for (const guildId of this.guilds.keys()) this.removeGuild(guildId);
   }

   // Keep the requested ranges for resume, but release shared lists and cancel in-flight loads.
   public suspend(guildId?: Snowflake) {
      for (const [id, windows] of this.guilds) {
         if (guildId !== undefined && id !== guildId) continue;
         for (const [channelId, window] of windows) {
            if (window.reference) this.manager.release(window.reference);
            windows.set(channelId, { ranges: window.ranges });
         }
      }
   }

   public async resume() {
      for (const guildId of this.guilds.keys()) await this.syncGuild(guildId);
   }

   public async syncGuild(guildId: Snowflake) {
      const windows = this.guilds.get(guildId);
      if (!windows || !this.session.canSyncMemberList(guildId) || !this.session.user) return;

      // A visibility refresh may replace pending windows while an earlier channel loads.
      const snapshot = [...windows];
      for (const [channelId, previous] of snapshot) {
         if (!this.session.canSyncMemberList(guildId)) return;
         if (this.guilds.get(guildId)?.get(channelId) !== previous) continue;
         if (!this.session.isSubscribed(channelId)) {
            this.removeChannel(guildId, channelId);
            continue;
         }

         const window = { ...previous };
         windows.set(channelId, window);
         let list = window.reference && this.manager.get(window.reference);
         if (!list) {
            const acquired = await this.manager.acquire(guildId, channelId, this.session.user.id);
            if (this.guilds.get(guildId)?.get(channelId) !== window || !this.session.canSyncMemberList(guildId)) {
               if (acquired) this.manager.release(acquired.reference);
               continue;
            }
            if (!acquired) {
               this.removeChannel(guildId, channelId);
               continue;
            }

            window.reference = acquired.reference;
            list = acquired.list;
         }

         await this.syncWindow(channelId, window, list);
      }
   }

   private async syncWindow(channelId: Snowflake, window: ChannelWindow, list: ChannelMemberList) {
      const { guildId } = list;

      // A rebuild can replace the group array between ranges. Retry the whole snapshot once.
      for (let attempt = 0; attempt < 2; attempt++) {
         const groups = list.getGroups();
         const ops: GatewayMemberListOp[] = [];
         for (const range of window.ranges) {
            const rows = await list.loadRows(...range);
            if (this.guilds.get(guildId)?.get(channelId) !== window || !this.session.canSyncMemberList(guildId)) return;
            if (!this.session.isSubscribed(channelId) || !window.reference || this.manager.get(window.reference) !== list) return;
            if (!rows || groups !== list.getGroups()) break;

            const ids = rows.flatMap((row) => (row.type === "member" ? [row.member.user.id] : []));
            const presences = new Map(this.presenceManager.getGuildMemberPresences(ids).map((presence) => [presence.user.id, presence]));
            const items: GatewayMemberListItem[] = rows.map((row) =>
               row.type === "group" ? { group: { id: row.id } } : { member: { ...row.member, presence: presences.get(row.member.user.id) } },
            );
            ops.push({ op: "SYNC", range, items });
         }
         if (ops.length !== window.ranges.length) continue;

         // Resume sends a fresh, authorized window. Keep private rows out of the replay buffer.
         this.session.send(
            {
               op: GatewayOperations.DISPATCH,
               t: "guild_member_list_update",
               d: { guildId, id: list.id, memberCount: list.getMemberCount(), onlineCount: list.getOnlineCount(), groups, ops },
            },
            true,
            false,
         );
         return;
      }
   }
}
