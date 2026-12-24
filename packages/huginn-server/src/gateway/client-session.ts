import type { APIGuildChannel, GatewayIdentifyProperties, GatewayPayload, Snowflake } from "@huginnjs/shared";
import type { Peer } from "crossws";

import { CommonClientSession } from "@huginn/backend-shared";
import { prisma, selectRelationshipUser } from "@huginn/backend-shared/database";
import { ChannelType, CONSTANTS, GatewayCode, GatewayOperations, RelationshipType, WorkerID, idFix, recordSpanError } from "@huginnjs/shared";

import { filterGuildChannel } from "#utils/helpers";
import { getVisibleChannels } from "#utils/permissions";

import type { ChannelMemberListSubscriptions } from "./channel-member-list-subscriptions";
import type { VoiceManager } from "./voice-manager";

export class ClientSession extends CommonClientSession<GatewayPayload, GatewayIdentifyProperties> {
   private readonly presenceSources = new Map<Snowflake, Set<string>>();
   private readonly guildChannels = new Map<Snowflake, Map<Snowflake, APIGuildChannel>>();
   private readonly pausedGuilds = new Map<Snowflake, Array<{ t: string; d: GatewayPayload }>>();
   private readonly guildSubscriptionRefreshes = new Map<Snowflake, Promise<void>>();
   private readonly mutedGuildTyping = new Set<Snowflake>();

   public memberListSubscriptions?: ChannelMemberListSubscriptions;
   public onGuildMembershipChange?: (guildId: Snowflake, member: boolean) => void;

   public authSessionId?: Snowflake;
   public get authenticated(): boolean {
      return !!this.user && !!this.properties;
   }

   public constructor(peer: Peer, sessionId: Snowflake, sentMessagesLimit: number) {
      super(peer, sessionId, WorkerID.GATEWAY, sentMessagesLimit);
   }

   public *getSubscribedGuildIds() {
      // Paused refreshes can leave a placeholder until membership is confirmed.
      for (const guildId of this.guildChannels.keys()) {
         if (this.isSubscribed(guildId)) yield guildId;
      }
   }

   public override async subscribeToTopics() {
      await super.subscribeToTopics();

      if (!this.authenticated || !this.user) {
         return;
      }

      const userId = this.user.id;
      this.subscribe("application_catalog");

      const relationships = await prisma.relationship.getUserRelationships(userId, {
         select: { ...selectRelationshipUser, type: true },
      });
      const channels = await prisma.channel.getUserChannels(userId, true, {
         select: { id: true, recipients: { select: { id: true } }, type: true },
      });

      // public users include any user that we can see
      const publicUserIds = new Set([...relationships.map((x) => x.user.id), ...channels.flatMap((x) => x.recipients).map((x) => x.id)]);
      publicUserIds.delete(userId);

      this.presenceSources.clear();
      for (const relationship of relationships) {
         if (relationship.type === RelationshipType.FRIEND) this.setPresenceSource(relationship.user.id, "friend", true);
      }

      for (const channel of channels) {
         this.subscribe(channel.id);
         if (channel.type === ChannelType.GROUP_DM) {
            for (const recipient of channel.recipients) this.setPresenceSource(recipient.id, channel.id, true);
         }
      }

      for (const userId of publicUserIds) {
         this.subscribe(`${userId}_public`);
      }

      const guilds = await prisma.guild.getUserGuilds(userId, { select: { id: true } });
      const guildIds = new Set([...this.guildChannels.keys(), ...guilds.map(({ id }) => id)]);
      await Promise.all([...guildIds].map((guildId) => this.refreshGuildSubscriptions(guildId)));
   }

   // Only the first shared connection and the last removal change what this session can see.
   public setPresenceSource(userId: Snowflake, source: string, visible: boolean) {
      if (userId === this.user?.id) return;

      const sources = this.presenceSources.get(userId);
      if (visible) {
         if (sources) {
            sources.add(source);
            return;
         }

         this.presenceSources.set(userId, new Set([source]));
         this.subscribe(`${userId}_presence`);
         return true;
      }

      if (!sources && (source !== "friend" || !this.isSubscribed(`${userId}_presence`))) return;
      sources?.delete(source);
      if (sources?.size) return;

      this.presenceSources.delete(userId);
      this.unsubscribe(`${userId}_presence`);
      return false;
   }

   public getPresenceUsers(source: string) {
      const users: Snowflake[] = [];
      for (const [userId, sources] of this.presenceSources) {
         if (sources.has(source)) users.push(userId);
      }
      return users;
   }

   public canSyncMemberList(guildId: Snowflake) {
      return !this.isStale && !this.pausedGuilds.has(guildId) && this.isSubscribed(guildId);
   }

   public setGuildTyping(guildId: Snowflake, enabled: boolean) {
      if (enabled) this.mutedGuildTyping.delete(guildId);
      else this.mutedGuildTyping.add(guildId);
   }

   public override sendToTopic(topic: string, data: GatewayPayload) {
      if (data.op === GatewayOperations.DISPATCH && data.t === "typing_start" && data.d.guildId && this.mutedGuildTyping.has(data.d.guildId)) return;

      for (const [guildId, pending] of this.pausedGuilds) {
         if (!this.guildChannels.get(guildId)?.has(topic)) continue;

         if (pending.length >= CONSTANTS.WEBSOCKET_SESSION_SENT_MESSAGES_LIMIT) {
            this.peer.close(GatewayCode.INVALID_SESSION, "INVALID_SESSION");
            return;
         }
         pending.push({ t: topic, d: { ...data } });
         return;
      }

      super.sendToTopic(topic, data);
   }

   public pauseGuildEvents(guildId: Snowflake) {
      this.memberListSubscriptions?.suspend(guildId);
      this.pausedGuilds.set(guildId, []);
   }

   public async resumeGuildEvents(guildId: Snowflake, voiceManager: VoiceManager) {
      const pending = this.pausedGuilds.get(guildId);
      try {
         if (this.guildChannels.has(guildId) || this.guildSubscriptionRefreshes.has(guildId)) {
            await this.refreshGuildSubscriptions(guildId, voiceManager);

            const state = this.user && voiceManager.getVoiceState(this.user.id);
            if (state?.sessionId === this.sessionId && state.guildId === guildId && state.channelId && !this.isSubscribed(state.channelId)) {
               const disconnected = { ...state, channelId: null, guildId: null };
               voiceManager.updateVoiceState(disconnected);
               this.send({ op: GatewayOperations.DISPATCH, t: "voice_state_update", d: disconnected }, true, true);
            }
         }
         for (const { t, d } of pending ?? []) {
            if (this.isSubscribed(t)) super.sendToTopic(t, d);
         }
      } catch (error) {
         for (const channelId of this.guildChannels.get(guildId)?.keys() ?? []) {
            this.unsubscribe(channelId);
         }
         this.unsubscribe(guildId);
         this.peer.close(GatewayCode.INVALID_SESSION, "INVALID_SESSION");
         throw error;
      } finally {
         this.pausedGuilds.delete(guildId);
      }

      // A failed window load must not fail the completed permission change.
      await this.memberListSubscriptions?.syncGuild(guildId).catch(recordSpanError);
   }

   public async refreshGuildSubscriptions(guildId: Snowflake, voiceManager?: VoiceManager) {
      const userId = this.user?.id;
      if (!userId) return;

      const previousRefresh = this.guildSubscriptionRefreshes.get(guildId);
      const refresh = (async () => {
         await previousRefresh?.catch(() => undefined);
         const visibleChannels = await getVisibleChannels(userId, guildId);
         const previous = this.guildChannels.get(guildId);
         if (this.pausedGuilds.has(guildId) && !voiceManager) {
            if (!previous) this.guildChannels.set(guildId, new Map());
            return;
         }

         if (visibleChannels === null) {
            this.unsubscribe(guildId);
            for (const channelId of previous?.keys() ?? []) {
               this.unsubscribe(channelId);
            }
            this.guildChannels.delete(guildId);
            this.mutedGuildTyping.delete(guildId);
            this.memberListSubscriptions?.removeGuild(guildId);
            this.onGuildMembershipChange?.(guildId, false);
            return;
         }

         const channels = idFix(visibleChannels).map(filterGuildChannel);

         const next = new Map(channels.map((channel) => [channel.id, channel]));
         const subscribed = this.isSubscribed(guildId);
         this.subscribe(guildId);
         this.guildChannels.set(guildId, next);
         if (!subscribed) this.onGuildMembershipChange?.(guildId, true);

         for (const [channelId, { type }] of previous ?? []) {
            if (next.has(channelId)) continue;
            this.memberListSubscriptions?.removeChannel(guildId, channelId);
            this.unsubscribe(channelId);
            if (voiceManager) {
               this.send({ op: GatewayOperations.DISPATCH, t: "channel_delete", d: { id: channelId, guildId, type } }, true, true);
            }
         }

         for (const channel of channels) {
            this.subscribe(channel.id);
            if (voiceManager && previous && !previous.has(channel.id)) {
               this.send({ op: GatewayOperations.DISPATCH, t: "channel_create", d: channel }, true, true);
               if (channel.type === ChannelType.GUILD_VOICE) {
                  for (const state of voiceManager.getVoiceStates([channel.id])) {
                     this.send({ op: GatewayOperations.DISPATCH, t: "voice_state_update", d: state }, true, true);
                  }
               }
            }
         }
      })();
      this.guildSubscriptionRefreshes.set(guildId, refresh);

      try {
         await refresh;
      } finally {
         if (this.guildSubscriptionRefreshes.get(guildId) === refresh) {
            this.guildSubscriptionRefreshes.delete(guildId);
         }
      }
   }
}
