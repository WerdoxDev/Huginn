import { prisma } from "@huginn/backend-shared/database";
import {
   ChannelType,
   computeChannelPermissions,
   getChannelMemberListId,
   hasPermission,
   P,
   recordSpanError,
   type Snowflake,
   type GatewayMemberListItem,
   type GatewayMemberListGroup,
} from "@huginnjs/shared";

import { loadChannelContext } from "#utils/permissions";

import type { PresenceManager } from "./presence-manager";

import { ChannelMemberList } from "./channel-member-list";

type Entry = {
   list: ChannelMemberList;
   ready: Promise<void>;
   needsRebuild?: boolean;
   references: Set<ChannelMemberListReference>;
};

type GuildLists = {
   lists: Map<string, Entry>;
   refreshing?: boolean;
   pending?: Map<Snowflake, boolean> | "rebuild";
   viewers: Map<Snowflake, Set<ChannelMemberListReference>>;
   channels: Map<Snowflake, Map<ChannelMemberListReference, Entry | undefined>>;
};

export type UnchangedPrefix = { groups: readonly GatewayMemberListGroup[]; length: number };

export type ChannelMemberListReference = {
   readonly guildId: Snowflake;
   readonly channelId: Snowflake;
   readonly positions: Map<Snowflake, { range: number; offset: number }[]>;
   readonly refresh?: (list: ChannelMemberList, userId?: Snowflake, prefix?: UnchangedPrefix) => Promise<void>;
};

export class ChannelMemberListManager {
   private readonly guilds = new Map<Snowflake, GuildLists>();

   public constructor(private readonly presenceManager: PresenceManager) {}

   public refreshPresence(guildId: Snowflake, userId: Snowflake) {
      const guild = this.guilds.get(guildId);
      if (!guild) return;

      for (const reference of guild.viewers.get(userId) ?? []) {
         const list = this.get(reference);
         if (list) reference.refresh?.(list, userId).catch(recordSpanError);
      }
   }

   public indexWindow(reference: ChannelMemberListReference, ranges: readonly GatewayMemberListItem[][]) {
      const guild = this.guilds.get(reference.guildId);
      if (!guild) return;

      this.unindexWindow(guild, reference);
      for (const [range, items] of ranges.entries()) {
         for (const [offset, item] of items.entries()) {
            if (!("member" in item)) continue;

            const id = item.member.user.id;
            const positions = reference.positions.get(id);
            if (positions) {
               positions.push({ range, offset });
               continue;
            }

            reference.positions.set(id, [{ range, offset }]);
            const viewers = guild.viewers.get(id);
            if (viewers) viewers.add(reference);
            else guild.viewers.set(id, new Set([reference]));
         }
      }
   }

   private unindexWindow(guild: GuildLists, reference: ChannelMemberListReference) {
      for (const id of reference.positions.keys()) {
         const viewers = guild.viewers.get(id);
         if (viewers?.delete(reference) && !viewers.size) guild.viewers.delete(id);
      }
      reference.positions.clear();
   }

   public async refreshProfile(userId: Snowflake) {
      if (!this.guilds.size) return;

      // HTTP profile changes can arrive without a connected gateway session.
      const guilds = await prisma.guild.getUserGuilds(userId, { select: { id: true } });
      for (const { id } of guilds) this.refreshGuild(id);
   }

   public refreshGuild(guildId: Snowflake, transition?: { userId: Snowflake; online: boolean }) {
      const guild = this.guilds.get(guildId);
      if (!guild) return;

      // Collapse bursts into one rebuild per shared list, retaining changes during a load.
      if (!transition) guild.pending = "rebuild";
      else if (guild.pending !== "rebuild") {
         guild.pending ??= new Map();
         guild.pending.set(transition.userId, transition.online);
      }

      if (guild.refreshing) return;
      guild.refreshing = true;
      queueMicrotask(async () => {
         try {
            while (guild.pending && this.guilds.get(guildId) === guild) {
               const pending = guild.pending;
               guild.pending = undefined;
               await Promise.all([...guild.lists.values()].map((entry) => this.refreshList(entry, pending).catch(recordSpanError)));

               // A rapid disconnect and reconnect can leave the row in place with a new badge.
               if (pending !== "rebuild") {
                  for (const [id, online] of pending) {
                     if (online) this.refreshPresence(guildId, id);
                  }
               }
            }
         } finally {
            guild.refreshing = false;
         }
      });
   }

   private async refreshList(entry: Entry, pending: Map<Snowflake, boolean> | "rebuild") {
      await entry.ready;
      const groups = entry.list.getGroups();
      let prefix: UnchangedPrefix | undefined;

      try {
         if (pending === "rebuild" || entry.needsRebuild) {
            await entry.list.rebuild();
            entry.needsRebuild = false;
         } else {
            const length = await entry.list.updateOnlineMembers(pending);
            if (length !== undefined) prefix = { groups, length };
         }
      } catch (error) {
         // After a failed read the next transition alone cannot reconstruct the ordering.
         entry.needsRebuild = true;
         throw error;
      }

      if (groups === entry.list.getGroups()) return;

      await Promise.all([...entry.references].map((reference) => reference.refresh?.(entry.list, undefined, prefix).catch(recordSpanError)));
   }

   public async acquire(guildId: Snowflake, channelId: Snowflake, viewerId: Snowflake, refresh?: ChannelMemberListReference["refresh"]) {
      let guild = this.guilds.get(guildId);
      if (!guild) {
         guild = { lists: new Map(), channels: new Map(), viewers: new Map() };
         this.guilds.set(guildId, guild);
      }

      // Track pending authorization too, so channel removal cancels in-flight acquisitions.
      const references = guild.channels.get(channelId) ?? new Map<ChannelMemberListReference, Entry | undefined>();
      const reference: ChannelMemberListReference = { guildId, channelId, refresh, positions: new Map() };
      references.set(reference, undefined);
      guild.channels.set(channelId, references);

      let acquired = false;
      try {
         const ctx = await loadChannelContext(viewerId, channelId);
         if (ctx?.kind !== "guild" || ctx.guildId !== guildId || ctx.type !== ChannelType.GUILD_TEXT) return;
         if (!hasPermission(computeChannelPermissions(ctx), P.VIEW_CHANNEL) || !references.has(reference)) return;

         const id = getChannelMemberListId(ctx.everyone, ctx.permissionOverwrites);
         let entry = guild.lists.get(id);
         if (!entry) {
            // Any active channel sharing this list can supply the SQL visibility rules.
            const consumers = new Set([reference]);
            const list = new ChannelMemberList(guildId, id, this.presenceManager, () => consumers.values().next().value?.channelId);
            entry = { list, ready: list.rebuild(), references: consumers };
            guild.lists.set(id, entry);
         } else {
            entry.references.add(reference);
         }

         references.set(reference, entry);
         await entry.ready;
         if (!references.has(reference)) return;

         acquired = true;
         return { list: entry.list, reference };
      } finally {
         if (!acquired) this.release(reference);
      }
   }

   public get(reference: ChannelMemberListReference) {
      const references = this.guilds.get(reference.guildId)?.channels.get(reference.channelId);
      return references?.get(reference)?.list;
   }

   public release(reference: ChannelMemberListReference) {
      const guild = this.guilds.get(reference.guildId);
      const references = guild?.channels.get(reference.channelId);
      const entry = references?.get(reference);
      if (!guild || !references?.delete(reference)) return;

      this.unindexWindow(guild, reference);
      if (entry && entry.references.delete(reference) && !entry.references.size) guild.lists.delete(entry.list.id);
      if (!references.size) guild.channels.delete(reference.channelId);
      if (!guild.channels.size) this.guilds.delete(reference.guildId);
   }

   public removeChannel(guildId: Snowflake, channelId: Snowflake) {
      const references = this.guilds.get(guildId)?.channels.get(channelId);
      if (!references) return;

      for (const reference of references.keys()) this.release(reference);
   }

   public removeGuild(guildId: Snowflake) {
      const guild = this.guilds.get(guildId);
      if (!guild) return;

      for (const channelId of guild.channels.keys()) this.removeChannel(guildId, channelId);
   }
}
