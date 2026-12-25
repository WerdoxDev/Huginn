import { isValidId } from "@huginn/backend-shared/database";
import {
   CONSTANTS,
   type GatewayGuildSubscriptionsBulkData,
   type GatewayMemberListGroup,
   type GatewayMemberListItem,
   type GatewayMemberListOp,
   type GatewayMemberListRange,
   GatewayOperations,
   type Snowflake,
} from "@huginnjs/shared";

import type { ChannelMemberList } from "./channel-member-list";
import type { ChannelMemberListManager, ChannelMemberListReference, UnchangedPrefix } from "./channel-member-list-manager";
import type { ClientSession } from "./client-session";
import type { PresenceManager } from "./presence-manager";

import { diffMemberListRange } from "./channel-member-list-ops";

type ChannelWindow = {
   items?: GatewayMemberListItem[][];
   groups?: readonly GatewayMemberListGroup[];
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
            const acquired = await this.manager.acquire(guildId, channelId, this.session.user.id, (list, userId, prefix) =>
               this.refreshWindow(channelId, list, userId, prefix),
            );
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

   private async refreshWindow(channelId: Snowflake, list: ChannelMemberList, userId?: Snowflake, prefix?: UnchangedPrefix) {
      const window = this.guilds.get(list.guildId)?.get(channelId);
      if (!window?.reference || this.manager.get(window.reference) !== list) return;
      if (!this.session.canSyncMemberList(list.guildId) || !this.session.isSubscribed(channelId)) return;

      if (!userId) {
         if (prefix && window.groups === prefix.groups && window.ranges.every(([, end]) => end < prefix.length)) {
            window.groups = list.getGroups();
            if (!Bun.deepEquals(prefix.groups, window.groups)) this.send(list, []);
            return;
         }

         return this.syncWindow(channelId, window, list, true);
      }
      if (!window.items || window.groups !== list.getGroups()) return;

      const ops: GatewayMemberListOp[] = [];
      const presence = this.presenceManager.getMemberListPresence(userId);
      for (const { range: i, offset } of window.reference.positions.get(userId) ?? []) {
         const items = window.items[i];
         const row = items[offset];
         if (!row || !("member" in row) || row.member.user.id !== userId) continue;

         if (Bun.deepEquals(row.member.presence, presence)) continue;

         const item = { member: { ...row.member, presence } };
         items[offset] = item;
         ops.push({ op: "UPDATE", index: window.ranges[i][0] + offset, item });
      }
      if (ops.length) this.send(list, ops);
   }

   private async syncWindow(channelId: Snowflake, window: ChannelWindow, list: ChannelMemberList, live = false) {
      const { guildId } = list;

      // A rebuild can replace the group array between ranges. Retry the whole snapshot once.
      for (let attempt = 0; attempt < 2; attempt++) {
         const groups = list.getGroups();
         const ranges = [];
         for (const range of window.ranges) {
            const rows = await list.loadRows(...range);
            if (this.guilds.get(guildId)?.get(channelId) !== window || !this.session.canSyncMemberList(guildId)) return;
            if (!this.session.isSubscribed(channelId) || !window.reference || this.manager.get(window.reference) !== list) return;
            if (!rows || groups !== list.getGroups()) break;

            ranges.push(rows);
         }
         if (ranges.length !== window.ranges.length) continue;

         // Resolve presence after all database reads so an intervening badge update cannot be overwritten.
         const snapshots = ranges.map((rows) =>
            rows.map((row): GatewayMemberListItem =>
               row.type === "group"
                  ? { group: { id: row.id } }
                  : { member: { ...row.member, presence: this.presenceManager.getMemberListPresence(row.member.user.id) } },
            ),
         );
         const canShift = window.ranges.length === 1 && this.guilds.get(guildId)?.size === 1;
         const ops: GatewayMemberListOp[] = [];
         for (const [i, items] of snapshots.entries()) {
            const range = window.ranges[i];
            if (live && window.items) ops.push(...diffMemberListRange(range, window.items[i], items, canShift));
            else ops.push({ op: "SYNC", range, items });
         }

         const changed = !Bun.deepEquals(window.groups, groups);
         if (!window.reference) return;
         this.manager.indexWindow(window.reference, snapshots);
         window.items = snapshots;
         window.groups = groups;
         if (ops.length || changed) this.send(list, ops);
         return;
      }
   }

   private send(list: ChannelMemberList, ops: GatewayMemberListOp[]) {
      // Resume sends a fresh, authorized window. Keep private rows out of the replay buffer.
      this.session.send(
         {
            op: GatewayOperations.DISPATCH,
            t: "guild_member_list_update",
            d: { guildId: list.guildId, id: list.id, memberCount: list.getMemberCount(), onlineCount: list.getOnlineCount(), groups: list.getGroups(), ops },
         },
         true,
         false,
      );
   }
}
