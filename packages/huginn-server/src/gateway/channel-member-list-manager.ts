import { prisma } from "@huginn/backend-shared/database";
import {
   ChannelType,
   computeChannelPermissions,
   getChannelMemberListId,
   hasPermission,
   P,
   recordSpanError,
   type Snowflake,
   type GatewayGuildMemberListUpdateData,
   type GatewayMemberListRange,
   type GatewayMemberListGroup,
} from "@huginnjs/shared";

import { loadGuildChannelContexts } from "#utils/permissions";

import type { PresenceManager } from "./presence-manager";

import { ChannelMemberList } from "./channel-member-list";
import { ChannelMemberListWindow } from "./channel-member-list-window";

type Entry = {
   windows: Map<string, ChannelMemberListWindow>;
   list: ChannelMemberList;
   ready: Promise<void>;
   needsRebuild?: boolean;
   references: Set<ChannelMemberListReference>;
};

const MAX_VIEWERS_PER_BATCH = 256;

type ViewerBatch = {
   viewers: Set<Snowflake>;
   contexts: ReturnType<typeof loadGuildChannelContexts>;
};

type GuildLists = {
   viewerBatches: Map<Snowflake, ViewerBatch>;
   lists: Map<string, Entry>;
   refreshing?: boolean;
   pending?: Map<Snowflake, boolean> | "rebuild";
   viewers: Map<Snowflake, Set<ChannelMemberListWindow>>;
   channels: Map<Snowflake, Map<ChannelMemberListReference, Entry | undefined>>;
};

export type UnchangedPrefix = { groups: readonly GatewayMemberListGroup[]; length: number };

export type ChannelMemberListReference = {
   readonly guildId: Snowflake;
   readonly channelId: Snowflake;
   window?: ChannelMemberListWindow;
};

export class ChannelMemberListManager {
   private readonly guilds = new Map<Snowflake, GuildLists>();

   public constructor(private readonly presenceManager: PresenceManager) {}

   public refreshPresence(guildId: Snowflake, userId: Snowflake) {
      const guild = this.guilds.get(guildId);
      if (!guild) return;

      for (const window of guild.viewers.get(userId) ?? []) window.refreshPresence(userId);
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

      // Even an unchanged ordering can unblock a window waiting for consistent presence.
      await Promise.all([...entry.windows.values()].map((window) => window.refresh(prefix).catch(recordSpanError)));
   }

   private async loadViewerContext(guild: GuildLists, guildId: Snowflake, channelId: Snowflake, viewerId: Snowflake) {
      let batch = guild.viewerBatches.get(channelId);
      if (!batch || (batch.viewers.size >= MAX_VIEWERS_PER_BATCH && !batch.viewers.has(viewerId))) {
         const viewers = new Set<Snowflake>();
         // Collect synchronous acquisitions only. Later requests must read fresh permissions.
         const contexts = Promise.resolve().then(() => {
            if (guild.viewerBatches.get(channelId)?.viewers === viewers) guild.viewerBatches.delete(channelId);
            return loadGuildChannelContexts(guildId, channelId, [...viewers]);
         });

         batch = { viewers, contexts };
         guild.viewerBatches.set(channelId, batch);
      }

      batch.viewers.add(viewerId);
      return (await batch.contexts).get(viewerId);
   }

   public async acquire(guildId: Snowflake, channelId: Snowflake, viewerId: Snowflake) {
      let guild = this.guilds.get(guildId);
      if (!guild) {
         guild = { viewerBatches: new Map(), lists: new Map(), channels: new Map(), viewers: new Map() };
         this.guilds.set(guildId, guild);
      }

      // Track pending authorization too, so channel removal cancels in-flight acquisitions.
      const references = guild.channels.get(channelId) ?? new Map<ChannelMemberListReference, Entry | undefined>();
      const reference: ChannelMemberListReference = { guildId, channelId };
      references.set(reference, undefined);
      guild.channels.set(channelId, references);

      let acquired = false;
      try {
         const ctx = await this.loadViewerContext(guild, guildId, channelId, viewerId);
         if (!ctx || ctx.guildId !== guildId || ctx.type !== ChannelType.GUILD_TEXT) return;
         if (!hasPermission(computeChannelPermissions(ctx), P.VIEW_CHANNEL) || !references.has(reference)) return;

         const id = getChannelMemberListId(ctx.everyone, ctx.permissionOverwrites);
         let entry = guild.lists.get(id);
         if (!entry) {
            // Any active channel sharing this list can supply the SQL visibility rules.
            const consumers = new Set([reference]);
            const list = new ChannelMemberList(guildId, id, this.presenceManager, () => consumers.values().next().value?.channelId);
            entry = { list, ready: list.rebuild(), references: consumers, windows: new Map() };
            guild.lists.set(id, entry);
         } else {
            entry.references.add(reference);
         }

         references.set(reference, entry);
         await entry.ready;
         if (!references.has(reference)) return;

         acquired = true;
         return reference;
      } finally {
         if (!acquired) this.release(reference);
      }
   }

   public has(reference: ChannelMemberListReference) {
      const references = this.guilds.get(reference.guildId)?.channels.get(reference.channelId);
      return !!references?.get(reference);
   }

   public async subscribe(
      reference: ChannelMemberListReference,
      ranges: GatewayMemberListRange[],
      canShift: boolean,
      send: (data: GatewayGuildMemberListUpdateData) => boolean,
   ) {
      const guild = this.guilds.get(reference.guildId);
      const entry = guild?.channels.get(reference.channelId)?.get(reference);
      if (!guild || !entry) return;

      const key = JSON.stringify([ranges, canShift]);
      if (reference.window?.key !== key) this.detach(entry, reference);

      let window = entry.windows.get(key);
      if (!window) {
         window = new ChannelMemberListWindow(key, entry.list, ranges, canShift, this.presenceManager, guild.viewers);
         entry.windows.set(key, window);
      }

      reference.window = window;
      await window.subscribe(reference, send);
   }

   private detach(entry: Entry, reference: ChannelMemberListReference) {
      const window = reference.window;
      if (window?.unsubscribe(reference)) entry.windows.delete(window.key);
      reference.window = undefined;
   }

   public release(reference: ChannelMemberListReference) {
      const guild = this.guilds.get(reference.guildId);
      const references = guild?.channels.get(reference.channelId);
      const entry = references?.get(reference);
      if (!guild || !references?.delete(reference)) return;

      if (entry) this.detach(entry, reference);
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
