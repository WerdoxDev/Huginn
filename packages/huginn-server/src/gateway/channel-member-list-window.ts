import {
   type GatewayGuildMemberListUpdateData,
   type GatewayMemberListGroup,
   type GatewayMemberListItem,
   type GatewayMemberListOp,
   type GatewayMemberListRange,
   recordSpanError,
   type Snowflake,
} from "@huginnjs/shared";

import type { ChannelMemberList } from "./channel-member-list";
import type { ChannelMemberListReference, UnchangedPrefix } from "./channel-member-list-manager";
import type { PresenceManager } from "./presence-manager";

import { diffMemberListRange } from "./channel-member-list-ops";

type Subscriber = {
   send: (data: GatewayGuildMemberListUpdateData) => boolean;
   synced: boolean;
};

export class ChannelMemberListWindow {
   private readonly subscribers = new Map<ChannelMemberListReference, Subscriber>();
   private readonly positions = new Map<Snowflake, { range: number; offset: number }[]>();
   private items: GatewayMemberListItem[][] = [];
   private groups?: readonly GatewayMemberListGroup[];
   private pending?: Promise<void>;
   private needsSync = false;

   public constructor(
      public readonly key: string,
      private readonly list: ChannelMemberList,
      private readonly ranges: GatewayMemberListRange[],
      private readonly canShift: boolean,
      private readonly presenceManager: PresenceManager,
      private readonly viewers: Map<Snowflake, Set<ChannelMemberListWindow>>,
   ) {}

   public async subscribe(reference: ChannelMemberListReference, send: Subscriber["send"]) {
      const subscriber = { send, synced: false };
      this.subscribers.set(reference, subscriber);

      if (this.groups === this.list.getGroups() && !this.needsSync) {
         this.deliver(subscriber, this.snapshot());
         return;
      }

      return this.pending ?? this.refresh();
   }

   public unsubscribe(reference: ChannelMemberListReference) {
      this.subscribers.delete(reference);
      if (this.subscribers.size) return false;

      this.unindex();
      return true;
   }

   private unindex() {
      for (const id of this.positions.keys()) {
         const viewers = this.viewers.get(id);
         if (viewers?.delete(this) && !viewers.size) this.viewers.delete(id);
      }
      this.positions.clear();
   }

   private index(ranges: GatewayMemberListItem[][]) {
      this.unindex();
      for (const [range, items] of ranges.entries()) {
         for (const [offset, item] of items.entries()) {
            if (!("member" in item)) continue;

            const id = item.member.user.id;
            const positions = this.positions.get(id);
            if (positions) {
               positions.push({ range, offset });
               continue;
            }

            this.positions.set(id, [{ range, offset }]);
            const viewers = this.viewers.get(id);
            if (viewers) viewers.add(this);
            else this.viewers.set(id, new Set([this]));
         }
      }
   }

   public refreshPresence(userId: Snowflake) {
      if (this.groups !== this.list.getGroups() || this.needsSync) return;

      const ops: GatewayMemberListOp[] = [];
      const presence = this.presenceManager.getMemberListPresence(userId);
      if (this.list.isOnline(userId) !== (presence.status !== "offline")) return;

      for (const { range, offset } of this.positions.get(userId) ?? []) {
         const row = this.items[range][offset];
         if (!("member" in row) || Bun.deepEquals(row.member.presence, presence)) continue;

         const item = { member: { ...row.member, presence } };
         this.items[range][offset] = item;
         ops.push({ op: "UPDATE", index: this.ranges[range][0] + offset, item });
      }
      if (ops.length) this.broadcast(ops);
   }

   public async refresh(prefix?: UnchangedPrefix) {
      if (this.pending) {
         await this.pending;
         if (!this.subscribers.size) return;
      }

      if (!this.needsSync) {
         if (this.groups === this.list.getGroups()) return;
         if (prefix && this.groups === prefix.groups && this.ranges.every(([, end]) => end < prefix.length)) {
            this.groups = this.list.getGroups();
            if (!Bun.deepEquals(prefix.groups, this.groups)) this.broadcast([]);
            return;
         }
      }

      this.pending ??= this.load().finally(() => {
         this.pending = undefined;
      });
      await this.pending;
   }

   private async load() {
      const { list } = this;

      // A rebuild can replace the group array between ranges. Retry the whole snapshot once.
      for (let attempt = 0; attempt < 2; attempt++) {
         const groups = list.getGroups();
         const ranges = [];
         for (const range of this.ranges) {
            const rows = await list.loadRows(...range);
            if (!this.subscribers.size) return;
            if (!rows || groups !== list.getGroups()) break;

            ranges.push(rows);
         }
         if (ranges.length !== this.ranges.length) continue;

         // Resolve presence after all reads so an intervening badge update cannot be overwritten.
         const snapshots = ranges.map((rows) =>
            rows.map((row): GatewayMemberListItem =>
               row.type === "group"
                  ? { group: { id: row.id } }
                  : { member: { ...row.member, presence: this.presenceManager.getMemberListPresence(row.member.user.id) } },
            ),
         );

         // A queued presence transition may still need to move the member.
         this.needsSync = snapshots.some((items) =>
            items.some((item) => "member" in item && list.isOnline(item.member.user.id) !== (item.member.presence?.status !== "offline")),
         );
         if (this.needsSync) return;

         const ops: GatewayMemberListOp[] = [];
         if (this.groups) {
            for (const [i, items] of snapshots.entries()) {
               ops.push(...diffMemberListRange(this.ranges[i], this.items[i], items, this.canShift));
            }
         }

         const changed = !Bun.deepEquals(this.groups, groups);
         this.index(snapshots);
         this.items = snapshots;
         this.groups = groups;
         this.broadcast(ops, changed);
         return;
      }
   }

   private data(ops: GatewayMemberListOp[]): GatewayGuildMemberListUpdateData {
      const { list } = this;
      return { guildId: list.guildId, id: list.id, memberCount: list.getMemberCount(), onlineCount: list.getOnlineCount(), groups: list.getGroups(), ops };
   }

   private snapshot() {
      return this.data(this.items.map((items, i) => ({ op: "SYNC", range: this.ranges[i], items })));
   }

   private broadcast(ops: GatewayMemberListOp[], groupsChanged = false) {
      const delta = ops.length || groupsChanged ? this.data(ops) : undefined;
      let snapshot: GatewayGuildMemberListUpdateData | undefined;
      for (const subscriber of this.subscribers.values()) {
         // New and skipped subscribers have no valid baseline for incremental operations.
         if (!subscriber.synced) this.deliver(subscriber, (snapshot ??= this.snapshot()));
         else if (delta) this.deliver(subscriber, delta);
      }
   }

   private deliver(subscriber: Subscriber, data: GatewayGuildMemberListUpdateData) {
      try {
         subscriber.synced = subscriber.send(data);
      } catch (error) {
         subscriber.synced = false;
         recordSpanError(error);
      }
   }
}
