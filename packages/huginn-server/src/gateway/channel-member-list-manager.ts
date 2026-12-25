import { prisma } from "@huginn/backend-shared/database";
import { ChannelType, computeChannelPermissions, getChannelMemberListId, hasPermission, P, recordSpanError, type Snowflake } from "@huginnjs/shared";

import { loadChannelContext } from "#utils/permissions";

import type { PresenceManager } from "./presence-manager";

import { ChannelMemberList } from "./channel-member-list";

type Entry = {
   list: ChannelMemberList;
   ready: Promise<void>;
   references: Set<ChannelMemberListReference>;
};

type GuildLists = {
   lists: Map<string, Entry>;
   refreshing?: boolean;
   dirty?: boolean;
   channels: Map<Snowflake, Map<ChannelMemberListReference, Entry | undefined>>;
};

export type ChannelMemberListReference = {
   readonly guildId: Snowflake;
   readonly channelId: Snowflake;
   readonly refresh?: (list: ChannelMemberList, userId?: Snowflake) => Promise<void>;
};

export class ChannelMemberListManager {
   private readonly guilds = new Map<Snowflake, GuildLists>();

   public constructor(private readonly presenceManager: PresenceManager) {}

   public refreshPresence(guildId: Snowflake, userId: Snowflake) {
      const guild = this.guilds.get(guildId);
      if (!guild) return;

      for (const { list, references } of guild.lists.values()) {
         for (const reference of references) reference.refresh?.(list, userId).catch(recordSpanError);
      }
   }

   public async refreshProfile(userId: Snowflake) {
      if (!this.guilds.size) return;

      // HTTP profile changes can arrive without a connected gateway session.
      const guilds = await prisma.guild.getUserGuilds(userId, { select: { id: true } });
      for (const { id } of guilds) this.refreshGuild(id);
   }

   public refreshGuild(guildId: Snowflake) {
      const guild = this.guilds.get(guildId);
      if (!guild) return;

      // Collapse bursts into one rebuild per shared list, retaining changes during a load.
      guild.dirty = true;
      if (guild.refreshing) return;
      guild.refreshing = true;
      queueMicrotask(async () => {
         try {
            while (guild.dirty && this.guilds.get(guildId) === guild) {
               guild.dirty = false;
               await Promise.all([...guild.lists.values()].map((entry) => this.refreshList(entry).catch(recordSpanError)));
            }
         } finally {
            guild.refreshing = false;
         }
      });
   }

   private async refreshList(entry: Entry) {
      await entry.ready;
      await entry.list.rebuild();

      await Promise.all([...entry.references].map((reference) => reference.refresh?.(entry.list).catch(recordSpanError)));
   }

   public async acquire(guildId: Snowflake, channelId: Snowflake, viewerId: Snowflake, refresh?: ChannelMemberListReference["refresh"]) {
      let guild = this.guilds.get(guildId);
      if (!guild) {
         guild = { lists: new Map(), channels: new Map() };
         this.guilds.set(guildId, guild);
      }

      // Track pending authorization too, so channel removal cancels in-flight acquisitions.
      const references = guild.channels.get(channelId) ?? new Map<ChannelMemberListReference, Entry | undefined>();
      const reference: ChannelMemberListReference = { guildId, channelId, refresh };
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
