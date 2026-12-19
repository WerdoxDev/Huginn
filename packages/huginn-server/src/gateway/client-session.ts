import type { APIGuildChannel, GatewayIdentifyProperties, GatewayPayload, Snowflake } from "@huginnjs/shared";
import type { Peer } from "crossws";

import { CommonClientSession } from "@huginn/backend-shared";
import { prisma, selectRelationshipUser } from "@huginn/backend-shared/database";
import { ChannelType, CONSTANTS, GatewayCode, GatewayOperations, RelationshipType, WorkerID, idFix } from "@huginnjs/shared";

import { filterGuildChannel } from "#utils/helpers";
import { getVisibleChannels } from "#utils/permissions";

export class ClientSession extends CommonClientSession<GatewayPayload, GatewayIdentifyProperties> {
   private readonly guildChannels = new Map<Snowflake, Map<Snowflake, APIGuildChannel>>();
   private readonly pausedGuilds = new Map<Snowflake, Array<{ t: string; d: GatewayPayload }>>();
   private readonly guildSubscriptionRefreshes = new Map<Snowflake, Promise<void>>();

   public authSessionId?: Snowflake;
   public get authenticated(): boolean {
      return !!this.user && !!this.properties;
   }

   public constructor(peer: Peer, sessionId: Snowflake, sentMessagesLimit: number) {
      super(peer, sessionId, WorkerID.GATEWAY, sentMessagesLimit);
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

      // TODO: CHANGE WHEN GUILDS ARE A THING
      // presence users include users that we can fully see their presence. This include group dms, friends, and later guilds
      const presenceUserIds = new Set([
         ...relationships.filter((x) => x.type === RelationshipType.FRIEND).map((x) => x.user.id),
         ...channels
            .filter((x) => x.type === ChannelType.GROUP_DM)
            .flatMap((x) => x.recipients)
            .map((x) => x.id),
      ]);

      presenceUserIds.delete(userId);
      publicUserIds.delete(userId);

      for (const channel of channels) {
         this.subscribe(channel.id);
      }

      // Users from Relationships
      for (const userId of publicUserIds) {
         this.subscribe(`${userId}_public`);
      }

      for (const userId of presenceUserIds) {
         this.subscribe(`${userId}_presence`);
      }

      const guilds = await prisma.guild.getUserGuilds(userId, {
         select: { id: true },
      });

      const guildIds = new Set([...this.guildChannels.keys(), ...guilds.map(({ id }) => id)]);
      await Promise.all([...guildIds].map((guildId) => this.refreshGuildSubscriptions(guildId)));
   }

   public override sendToTopic(topic: string, data: GatewayPayload) {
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
      this.pausedGuilds.set(guildId, []);
   }

   public async resumeGuildEvents(guildId: Snowflake) {
      const pending = this.pausedGuilds.get(guildId);
      try {
         if (this.guildChannels.has(guildId) || this.guildSubscriptionRefreshes.has(guildId)) {
            await this.refreshGuildSubscriptions(guildId, true);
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
   }

   public async refreshGuildSubscriptions(guildId: Snowflake, sendEvents = false) {
      const userId = this.user?.id;
      if (!userId) return;

      const previousRefresh = this.guildSubscriptionRefreshes.get(guildId);
      const refresh = (async () => {
         await previousRefresh?.catch(() => undefined);
         const visibleChannels = await getVisibleChannels(userId, guildId);
         const previous = this.guildChannels.get(guildId);
         if (this.pausedGuilds.has(guildId) && !sendEvents) {
            if (!previous) this.guildChannels.set(guildId, new Map());
            return;
         }

         if (visibleChannels === null) {
            this.unsubscribe(guildId);
            for (const channelId of previous?.keys() ?? []) {
               this.unsubscribe(channelId);
            }
            this.guildChannels.delete(guildId);
            return;
         }

         const channels = idFix(visibleChannels).map(filterGuildChannel);

         const next = new Map(channels.map((channel) => [channel.id, channel]));
         this.subscribe(guildId);
         this.guildChannels.set(guildId, next);

         for (const [channelId, { type }] of previous ?? []) {
            if (next.has(channelId)) continue;
            this.unsubscribe(channelId);
            if (sendEvents) {
               this.send({ op: GatewayOperations.DISPATCH, t: "channel_delete", d: { id: channelId, guildId, type } }, true, true);
            }
         }

         for (const channel of channels) {
            this.subscribe(channel.id);
            if (sendEvents && previous && !previous.has(channel.id)) {
               this.send({ op: GatewayOperations.DISPATCH, t: "channel_create", d: channel }, true, true);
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
