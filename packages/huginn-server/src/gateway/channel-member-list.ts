import { prisma } from "@huginn/backend-shared/database";
import { selectGuildMember } from "@huginn/backend-shared/database/common";
import { type APIGuildMember, idFix, type Snowflake } from "@huginnjs/shared";

import { filterGuildMember } from "#utils/helpers";

import type { PresenceManager } from "./presence-manager";

type Group = { readonly id: string; readonly count: number };
type Header = { readonly type: "group"; readonly id: string };
type Row = Header | { readonly type: "member"; readonly userId: Snowflake };
type LoadedRow = Header | { type: "member"; member: APIGuildMember };

export class ChannelMemberList {
   private groups: Group[] = [];
   // The in-memory prefix includes the Offline header, but no offline members.
   private prefix: Row[] = [];
   private onlineIndexes = new Map<Snowflake, number>();
   private onlineIds: Snowflake[] = [];
   private memberCount = 0;
   private revision = 0;
   private readonly pendingRows = new Map<string, Promise<LoadedRow[] | undefined>>();

   public constructor(
      public readonly guildId: Snowflake,
      public readonly id: string,
      private readonly presenceManager: PresenceManager,
      private readonly getChannelId: () => Snowflake | undefined,
   ) {}

   public async rebuild(): Promise<void> {
      const revision = ++this.revision;
      const channelId = this.getChannelId();
      if (!channelId) return;

      const onlineIds = this.presenceManager.getOnlineGuildMemberIds(this.guildId);
      const { memberCount, online } = await prisma.guild.getChannelMemberList(this.guildId, channelId, onlineIds);
      if (revision !== this.revision) return;
      if (channelId !== this.getChannelId()) return this.rebuild();

      const prefix: Row[] = [];
      const indexes = new Map<Snowflake, number>();
      const groups: Group[] = [];
      let group: { id: string; count: number } | undefined;
      for (const { userId, groupId } of online) {
         if (group?.id !== groupId) {
            group = { id: groupId, count: 0 };
            groups.push(group);
            prefix.push({ type: "group", id: groupId });
         }

         group.count++;
         indexes.set(userId, prefix.length);
         prefix.push({ type: "member", userId });
      }

      const offlineCount = memberCount - online.length;
      if (offlineCount > 0) {
         groups.push({ id: "offline", count: offlineCount });
         prefix.push({ type: "group", id: "offline" });
      }

      this.groups = groups;
      this.prefix = prefix;
      this.onlineIndexes = indexes;
      this.onlineIds = [...indexes.keys()];
      this.memberCount = memberCount;
   }

   public getGroups(): readonly Group[] {
      return this.groups;
   }

   public getMemberCount() {
      return this.memberCount;
   }

   public getOnlineCount() {
      return this.onlineIds.length;
   }

   public getRowCount() {
      return this.memberCount + this.groups.length;
   }

   public async getMemberIndex(userId: Snowflake) {
      const index = this.onlineIndexes.get(userId);
      if (index !== undefined || this.memberCount === this.getOnlineCount()) return index;

      const channelId = this.getChannelId();
      if (!channelId) return;

      const snapshot = this.prefix;
      const offset = await prisma.guild.getOfflineChannelMemberIndex(this.guildId, channelId, this.onlineIds, userId);
      if (offset === undefined || snapshot !== this.prefix || channelId !== this.getChannelId()) return;
      return snapshot.length + offset;
   }

   public async getRows(start: number, end: number): Promise<Row[] | undefined> {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) throw new RangeError("Invalid member list range");

      const snapshot = this.prefix;
      const rows = snapshot.slice(start, end + 1);
      const offlineStart = Math.max(start, snapshot.length);
      const limit = Math.min(end + 1, this.getRowCount()) - offlineStart;
      if (limit <= 0) return rows;

      const channelId = this.getChannelId();
      if (!channelId) return;

      const ids = await prisma.guild.getOfflineChannelMemberIds(this.guildId, channelId, this.onlineIds, offlineStart - snapshot.length, limit);
      if (snapshot !== this.prefix || channelId !== this.getChannelId() || ids.length !== limit) return;

      for (const userId of ids) rows.push({ type: "member", userId });
      return rows;
   }

   // Viewers of the same range share a read during fan-out. Never retain offline rows after it settles.
   public loadRows(start: number, end: number) {
      const key = `${this.revision}:${start}:${end}`;
      const pending = this.pendingRows.get(key);
      if (pending) return pending;

      const rows = this.fetchRows(start, end).finally(() => this.pendingRows.delete(key));
      this.pendingRows.set(key, rows);
      return rows;
   }

   // Discard a stale window instead of shifting later rows into a missing member's position.
   private async fetchRows(start: number, end: number): Promise<LoadedRow[] | undefined> {
      const snapshot = this.prefix;
      const rows = await this.getRows(start, end);
      if (!rows || snapshot !== this.prefix) return;

      const ids = rows.flatMap((row) => (row.type === "member" ? [BigInt(row.userId)] : []));
      if (!ids.length) return rows.filter((row) => row.type === "group");

      const records = await prisma.guildMember.findMany({
         where: { guildId: BigInt(this.guildId), userId: { in: ids } },
         select: selectGuildMember,
      });
      if (snapshot !== this.prefix || records.length !== ids.length) return;

      const members = new Map(
         idFix(records)
            .map(filterGuildMember)
            .map((member) => [member.user.id, member]),
      );
      return rows.map((row) => (row.type === "group" ? row : { type: "member", member: members.get(row.userId)! }));
   }
}
