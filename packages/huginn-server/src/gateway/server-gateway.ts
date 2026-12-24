import { CommonWebsocket, createToken, DBErrorType, isDBError, verifyToken } from "@huginn/backend-shared";
import { isValidId, prisma } from "@huginn/backend-shared/database";
import {
   type GuildMemberPayload,
   type GuildPayload,
   omitChannelRecipient,
   omitRelationshipUserIds,
   selectChannelDefaults,
   type selectGatewayGuild,
   selectGuildMember,
   selectPrivateUser,
   selectRelationshipUser,
} from "@huginn/backend-shared/database/common";
import {
   analytics,
   canListGuildMembers,
   ChannelType,
   computeChannelPermissions,
   computePermissions,
   CONSTANTS,
   hasPermission,
   P,
   GatewayCode,
   type GatewayGuildCreateData,
   type GatewayHeartbeatAck,
   type GatewayHeartbeatData,
   type GatewayHello,
   type GatewayIdentifyData,
   GatewayOperations,
   type GatewayPayload,
   type GatewayRequestGuildMembersData,
   type GatewayResumeData,
   type GatewayUpdatePresenceData,
   type GatewayUpdateVoiceStateData,
   idFix,
   merge,
   pick,
   recordSpanError,
   type Snowflake,
   WorkerID,
} from "@huginnjs/shared";

import { filterChannel, filterGuild, filterGuildChannel, filterGuildMember } from "#utils/helpers";
import { getVisibleChannels, loadChannelContext, loadGuildContext } from "#utils/permissions";
import { escapeLikePattern } from "#utils/search";

import { dispatchToTopic } from "../utils/gateway-utils";
import { ChannelMemberListManager } from "./channel-member-list-manager";
import { ChannelMemberListSubscriptions } from "./channel-member-list-subscriptions";
import { ClientSession } from "./client-session";
import { PresenceManager } from "./presence-manager";
import { VoiceManager } from "./voice-manager";

export class ServerGateway extends CommonWebsocket<ClientSession, GatewayPayload> {
   public presenceManager: PresenceManager = new PresenceManager();
   public channelMemberListManager: ChannelMemberListManager = new ChannelMemberListManager(this.presenceManager);
   public voiceManager: VoiceManager = new VoiceManager();
   public voiceTokenExpiresAt: Map<Snowflake, number> = new Map();
   private readonly guildVisibilityUpdates = new Map<Snowflake, Promise<unknown>>();
   private readonly guildVisibilityWrites = new Set<Snowflake>();

   public async updateGuildVisibility<Result>(id: Snowflake, update: () => Promise<Result>): Promise<Result> {
      const guildId = BigInt(id).toString();
      const previousUpdate = this.guildVisibilityUpdates.get(guildId);
      const nextUpdate = (async () => {
         await previousUpdate?.catch(() => undefined);

         // Pause channel delivery before the write can revoke access.
         this.guildVisibilityWrites.add(guildId);
         this.channelMemberListManager.removeGuild(guildId);
         for (const session of this.sessions.values()) {
            session.pauseGuildEvents(guildId);
         }

         let result: Result;
         let refreshError: PromiseRejectedResult | undefined;
         try {
            result = await update();
         } finally {
            this.guildVisibilityWrites.delete(guildId);
            const results = await Promise.allSettled([...this.sessions.values()].map((session) => session.resumeGuildEvents(guildId, this.voiceManager)));
            refreshError = results.find((result) => result.status === "rejected");
         }

         if (refreshError) throw refreshError.reason;
         return result;
      })();
      this.guildVisibilityUpdates.set(guildId, nextUpdate);

      try {
         return await nextUpdate;
      } finally {
         if (this.guildVisibilityUpdates.get(guildId) === nextUpdate) {
            this.guildVisibilityUpdates.delete(guildId);
         }
      }
   }

   public async refreshUserGuildSubscriptions(userId: Snowflake, guildId: Snowflake) {
      const sessions = [...this.sessions.values()].filter((session) => session.user?.id === userId);
      await Promise.all(sessions.map((session) => session.refreshGuildSubscriptions(guildId)));
   }

   private updatePresenceSource(session: ClientSession, userId: Snowflake, source: string, visible: boolean) {
      const subscribed = session.setPresenceSource(userId, source, visible);
      if (subscribed !== undefined) this.presenceManager.sendToSession(session.sessionId, userId, !subscribed);
   }

   public updateFriendPresence(first: Snowflake, second: Snowflake, friends: boolean) {
      for (const session of this.sessions.values()) {
         if (session.user?.id === first) this.updatePresenceSource(session, second, "friend", friends);
         if (session.user?.id === second) this.updatePresenceSource(session, first, "friend", friends);
      }
   }

   public addGroupPresences(groupId: Snowflake, userIds: Snowflake[], addedId?: Snowflake) {
      const members = new Set(userIds);
      if (addedId && !members.has(addedId)) return;

      for (const session of this.sessions.values()) {
         if (!session.user || !members.has(session.user.id)) continue;

         if (addedId && session.user.id !== addedId) {
            this.updatePresenceSource(session, addedId, groupId, true);
         } else {
            for (const userId of members) this.updatePresenceSource(session, userId, groupId, true);
         }
      }
   }

   public removeGroupPresences(groupId: Snowflake, removedId?: Snowflake) {
      for (const session of this.sessions.values()) {
         if (!session.user) continue;

         if (removedId && session.user.id !== removedId) {
            this.updatePresenceSource(session, removedId, groupId, false);
         } else {
            for (const userId of session.getPresenceUsers(groupId)) this.updatePresenceSource(session, userId, groupId, false);
         }
      }
   }

   public revokeAuthSession(authSessionId: string) {
      for (const session of this.sessions.values()) {
         if (session.authSessionId === authSessionId) session.peer.close(GatewayCode.INVALID_SESSION, "SESSION_REVOKED");
      }
   }

   private async isAuthSessionActive(session: ClientSession): Promise<boolean> {
      if (!session.authenticated) return true;
      if (!session.authSessionId) return false;
      return !!(await prisma.authSession.findFirst({
         where: { id: BigInt(session.authSessionId), userId: BigInt(session.user!.id), revokedAt: null, expiresAt: { gt: new Date() } },
         select: { id: true },
      }));
   }

   public constructor() {
      super(
         {
            sessionDeleteTimeout: CONSTANTS.GATEWAY_SESSION_DELETE_TIMEOUT_MS,
            workerId: WorkerID.GATEWAY,
            sessionSentMessagesLimit: CONSTANTS.WEBSOCKET_SESSION_SENT_MESSAGES_LIMIT,
         },
         ClientSession,
      );
   }

   public createGuildCreateData(
      guild: GuildPayload<{ select: typeof selectGatewayGuild }>,
      currentMember: GuildMemberPayload<{ select: typeof selectGuildMember }>,
      channels: GatewayGuildCreateData["channels"],
   ): GatewayGuildCreateData {
      const members = guild.members.map(filterGuildMember);
      if (!members.some(({ user }) => user.id === currentMember.user.id)) {
         if (members.length === CONSTANTS.GATEWAY_GUILD_CREATE_MEMBER_LIMIT) members.pop();
         members.push(filterGuildMember(currentMember));
      }

      return {
         ...filterGuild(guild),
         channels,
         memberCount: guild._count.members,
         members,
         presences: this.presenceManager.getGuildMemberPresences(members.map(({ user }) => user.id)),
         voiceStates: this.voiceManager.getVoiceStates(channels.map(({ id }) => id)),
         joinedAt: currentMember.joinedAt.toISOString(),
      };
   }

   public onOpen(session: ClientSession) {
      session.memberListSubscriptions = new ChannelMemberListSubscriptions(session, this.channelMemberListManager, this.presenceManager);
      for (const guildId of this.guildVisibilityWrites) {
         session.pauseGuildEvents(guildId);
      }

      return analytics.startActiveSpan("gateway.onOpen", (span) => {
         span.setAttribute("params.session.id", session.sessionId);

         try {
            const helloData: GatewayHello = {
               op: GatewayOperations.HELLO,
               d: { heartbeatInterval: CONSTANTS.HEARTBEAT_INTERVAL, sessionId: session.sessionId },
            };

            span.setAttribute("heartbeat.interval", helloData.d.heartbeatInterval);
            session.send(helloData, false, false);
         } catch (e) {
            recordSpanError(e);
            session.peer.close(GatewayCode.UNKNOWN, "UNKNOWN");
         }
      });
   }

   public async onClose(session: ClientSession, event: { code?: number; reason?: string }) {
      session.memberListSubscriptions?.suspend();
      return analytics.startActiveSpan("gateway.onClose", (span) => {
         span.setAttributes(session.getDefaultAttributes());
         if (event.code) span.setAttribute("event.close.code", event.code);
         if (event.reason) span.setAttribute("event.close.reason", event.reason);
         span.end();
      });
   }

   public onDeleteSession(session: ClientSession): Promise<void> | void {
      session.memberListSubscriptions?.clear();
      return analytics.startActiveSpan("gateway.onDeleteSession", (span) => {
         span.setAttributes(session.getDefaultAttributes());
         try {
            if (!session.authenticated || !session.user) return;

            this.presenceManager.removeUserPresence(session.user.id, session);
            const voiceState = this.voiceManager.getVoiceState(session.user.id);
            if (voiceState?.sessionId === session.sessionId) {
               this.voiceManager.updateVoiceState({
                  userId: session.user.id,
                  sessionId: session.sessionId,
                  channelId: null,
                  guildId: null,
                  isAudioDeafened: false,
                  isAudioMuted: false,
                  isCameraOn: false,
                  isCameraInverted: false,
                  isAudioStreaming: false,
                  isScreenSharing: false,
               });

               span.setAttribute("session.user.voice_state_cleared", true);
            }
         } catch (e) {
            recordSpanError(e);
            throw e;
         }
      });
   }

   public async onMessage(session: ClientSession, data: GatewayPayload) {
      // To skip trace
      if (data.op === GatewayOperations.HEARTBEAT) {
         if (!(await this.isAuthSessionActive(session))) {
            session.peer.close(GatewayCode.INVALID_SESSION, "SESSION_REVOKED");
            return;
         }
         this.handleHeartbeat(session, data.d as GatewayHeartbeatData);
         return;
      }

      return await analytics.startActiveSpan("gateway.onMessage", async (span) => {
         span.setAttributes({
            ...session.getDefaultAttributes(),
            "params.message.op": data.op,
            "params.message.type": "t" in data ? data.t : "null",
         });

         try {
            if (!(await this.isAuthSessionActive(session))) {
               session.peer.close(GatewayCode.INVALID_SESSION, "SESSION_REVOKED");
               return;
            }
            let needsAuthentication = false;

            switch (data.op) {
               case GatewayOperations.IDENTIFY:
                  await this.handleIdentify(session, data.d);
                  break;
               case GatewayOperations.RESUME:
                  await this.handleResume(session, data.d);
                  break;
               default:
                  needsAuthentication = true;
            }

            span.setAttribute("session.needs_authentication", needsAuthentication);

            if (needsAuthentication && !session?.authenticated) {
               session.peer.close(GatewayCode.NOT_AUTHENTICATED, "NOT_AUTHENTICATED");
               return;
            }

            if (!needsAuthentication) return;

            switch (data.op) {
               case GatewayOperations.VOICE_STATE_UPDATE:
                  this.handleUpdateVoiceState(session, data.d);
                  break;
               case GatewayOperations.GUILD_SUBSCRIPTIONS_BULK:
                  await session.memberListSubscriptions?.update(data.d);
                  break;
               case GatewayOperations.REQUEST_GUILD_MEMBERS:
                  await this.handleRequestGuildMembers(session, data.d);
                  break;
               case GatewayOperations.PRESENCE_UPDATE:
                  this.handleUpdatePresence(session, data.d);
                  break;
               default:
                  session.peer.close(GatewayCode.UNKNOWN_OPCODE, "UNKNOWN_OPCODE");
            }
         } catch (e) {
            recordSpanError(e);
            throw e;
         }
      });
   }

   private handleHeartbeat(session: ClientSession, _data: GatewayHeartbeatData) {
      session.resetHeartbeatTimeout();
      const heartbeatAckData: GatewayHeartbeatAck = { op: GatewayOperations.HEARTBEAT_ACK };
      session.send(heartbeatAckData, false, true);
   }

   private async handleIdentify(session: ClientSession, data: GatewayIdentifyData) {
      return await analytics.startActiveSpan("gateway.handleIdentify", async (span) => {
         span.setAttributes({
            ...session.getDefaultAttributes(),
            "params.properties.client": data.properties.client,
            "params.properties.os": data.properties.os,
            "params.properties.device": data.properties.device,
         });

         try {
            const { valid, payload } = await verifyToken("user-access", data.token);
            span.setAttribute("token.valid", valid);

            if (!valid || !payload) {
               session.peer.close(GatewayCode.AUTHENTICATION_FAILED, "AUTHENTICATION_FAILED");
               return;
            }

            if (session?.authenticated) {
               session.peer.close(GatewayCode.ALREADY_AUTHENTICATED, "ALREADY_AUTHENTICATED");
               return;
            }

            const user = await prisma.user.getById(payload.id, { select: selectPrivateUser });
            span.setAttribute("user.id", user.id);

            if (!session) {
               throw new Error("session was null in handleIdentify");
            }

            await session.initialize(user, { ...data.properties });
            session.authSessionId = payload.sessionId;
            const updatedSession = await prisma.authSession.updateMany({
               where: { id: BigInt(payload.sessionId), userId: BigInt(user.id), revokedAt: null },
               data: {
                  deviceName: data.properties.device,
                  lastSeenAt: new Date(),
                  clientOs: data.properties.os,
                  clientName: data.properties.client,
                  ipAddress: session.peer.remoteAddress,
               },
            });
            if (!updatedSession.count) {
               session.peer.close(GatewayCode.INVALID_SESSION, "SESSION_REVOKED");
               return;
            }

            // Relationships
            const userRelationships = await prisma.relationship.getUserRelationships(user.id, {
               include: selectRelationshipUser,
               omit: omitRelationshipUserIds,
            });

            // Channels
            const userChannels = await prisma.channel.getUserChannels(user.id, false, {
               select: merge(selectChannelDefaults, omitChannelRecipient(user.id)),
            });

            // Read states (single batched query instead of per-channel N+1)
            const finalReadStates = await prisma.readState.getUserStatesWithUnreadCounts(user.id);

            // Settings
            const settings = await prisma.settings.getOrCreateSettings(user.id);

            const guildMemberships = await prisma.guild.getUserMemberships(user.id);
            const guildsWithVisibleChannels = await Promise.all(
               guildMemberships.map(async ({ guild, ...currentMember }) => ({
                  guild,
                  currentMember,
                  visibleChannels: await getVisibleChannels(user.id, guild.id),
               })),
            );

            this.presenceManager.setUserPresence(user.id, session, settings);

            const guilds = guildsWithVisibleChannels.flatMap(({ guild, currentMember, visibleChannels }) => {
               if (visibleChannels === null) return [];

               const channels = idFix(visibleChannels).map(filterGuildChannel);
               return [this.createGuildCreateData(guild, currentMember, channels)];
            });
            const snapshotUsers = new Set(guilds.flatMap((guild) => guild.members.map(({ user }) => user.id)));
            const presences = this.presenceManager.getUserPresences(session, snapshotUsers);

            const readyData: GatewayPayload = {
               op: GatewayOperations.DISPATCH,
               t: "ready",
               d: {
                  user,
                  privateChannels: userChannels.map((x) => filterChannel(x)),
                  relationships: userRelationships,
                  userSettings: settings,
                  presences,
                  readStates: finalReadStates,
                  callStates: this.voiceManager.getCallStates(userChannels.map((x) => x.id)),
                  voiceStates: this.voiceManager.getVoiceStates(userChannels.map((x) => x.id)),
                  sessions: this.presenceManager.getUserSessions(user.id)!,
                  guilds,
               },
            };

            session.send(readyData, true, false);

            this.presenceManager.sendUserPresenceUpdate(user.id);
            this.presenceManager.sendUserSessionUpdate(user.id);
         } catch (e) {
            recordSpanError(e);

            if (isDBError(e) && e.isErrorType(DBErrorType.NULL_USER)) {
               session.peer.close(GatewayCode.AUTHENTICATION_FAILED, "AUTHENTICATION_FAILED");
               return;
            }

            throw e;
         }
      });
   }

   private async handleResume(session: ClientSession, data: GatewayResumeData) {
      return await analytics.startActiveSpan("gateway.handleResume", async (span) => {
         span.setAttributes({ ...session.getDefaultAttributes(), "params.session.id": data.sessionId, "params.seq": data.seq });
         try {
            const { valid, payload } = await verifyToken("user-access", data.token);
            span.setAttribute("token.valid", valid);

            if (!valid || !payload) {
               session.peer.close(GatewayCode.AUTHENTICATION_FAILED, "AUTHENTICATION_FAILED");
               return;
            }

            const result = await this.resumeSession(session, data.sessionId, data.seq, payload.id);

            span.setAttribute("resume.result", !!result);

            if (!result) return;
            result.oldSession.authSessionId = payload.sessionId;

            const resumedData: GatewayPayload = {
               t: "resumed",
               op: GatewayOperations.DISPATCH,
               d: undefined,
            };

            result.oldSession.send(resumedData, true, false);
            // Resuming keeps the existing session's status and activities during the reconnect window.
            this.presenceManager.sendUserPresenceUpdate(result.user.id);
            this.presenceManager.sendUserSessionUpdate(result.user.id);

            await result.oldSession.memberListSubscriptions?.resume();
         } catch (e) {
            recordSpanError(e);
            throw e;
         }
      });
   }

   private async handleRequestGuildMembers(session: ClientSession, data: GatewayRequestGuildMembersData) {
      if (!session.user || !isValidId(data?.guildId)) return;

      const { guildId, query, userIds, limit = 0, presences = false, nonce } = data;
      const max = CONSTANTS.GATEWAY_GUILD_MEMBER_LOOKUP_LIMIT;
      if (!Number.isSafeInteger(limit) || limit < 0 || limit > max || typeof presences !== "boolean") return;
      if (nonce !== undefined && typeof nonce !== "string") return;
      if (userIds !== undefined) {
         if (query !== undefined || !Array.isArray(userIds) || !userIds.length || userIds.length > max) return;
         if (!userIds.every((id) => typeof id === "string")) return;
      } else {
         if (typeof query !== "string" || query.includes("\0")) return;
         if (query === "" && limit !== 0) return;
      }

      const ctx = await loadGuildContext(session.user.id, guildId);
      if (!ctx) return;
      if (query === "" && !canListGuildMembers(computePermissions(ctx))) return;

      // Freeze the ordered IDs for a stable chunk count, loading full members one chunk at a time.
      const dbGuildId = BigInt(guildId);
      const prefix = { startsWith: escapeLikePattern(query ?? ""), mode: "insensitive" as const };
      const matches = await prisma.guildMember.findMany({
         where: {
            guildId: dbGuildId,
            userId: userIds ? { in: userIds.filter(isValidId).map(BigInt) } : undefined,
            OR: query ? [{ nick: prefix }, { user: { username: prefix } }, { user: { displayName: prefix } }] : undefined,
         },
         orderBy: { userId: "asc" },
         take: query ? limit || max : undefined,
         select: { userId: true },
      });

      // A limit can omit valid members. Only report IDs absent from the full match set.
      let notFound: Snowflake[] = [];
      if (userIds) {
         const found = new Set(matches.map(({ userId }) => userId));
         notFound = userIds.filter((id) => !isValidId(id) || !found.has(BigInt(id)));
      }

      const count = limit ? Math.min(limit, matches.length) : matches.length;
      const size = CONSTANTS.GATEWAY_GUILD_MEMBERS_CHUNK_SIZE;
      const chunkCount = Math.max(1, Math.ceil(count / size));

      for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex++) {
         const start = chunkIndex * size;
         const ids = matches.slice(start, Math.min(start + size, count)).map(({ userId }) => userId);
         const rows = ids.length
            ? await prisma.guildMember.findMany({
                 where: { guildId: dbGuildId, userId: { in: ids } },
                 orderBy: { userId: "asc" },
                 select: selectGuildMember,
              })
            : [];

         if (!session.isSubscribed(dbGuildId.toString())) return;

         const members = idFix(rows).map(filterGuildMember);
         session.send(
            {
               op: GatewayOperations.DISPATCH,
               t: "guild_members_chunk",
               d: {
                  guildId,
                  members,
                  chunkIndex,
                  chunkCount,
                  notFound: chunkIndex === chunkCount - 1 ? notFound : [],
                  presences: presences ? this.presenceManager.getGuildMemberPresences(members.map(({ user }) => user.id)) : [],
                  nonce,
               },
            },
            true,
            true,
         );
      }
   }

   private async handleUpdateVoiceState(session: ClientSession, data: GatewayUpdateVoiceStateData) {
      return await analytics.startActiveSpan("gateway.handleUpdateVoiceState", async (span) => {
         span.setAttributes({
            ...session.getDefaultAttributes(),
            "params.channel.id": data.channelId ?? "null",
            "params.guild.id": data.guildId ?? "null",
            "params.is_audio_deafened": data.isAudioDeafened,
            "params.is_audio_muted": data.isAudioMuted,
            "params.is_camera_on": data.isCameraOn,
            "params.is_camera_inverted": data.isCameraInverted,
            "params.is_audio_streaming": data.isAudioStreaming,
            "params.is_screen_sharing": data.isScreenSharing,
         });

         try {
            const userId = session?.user?.id;
            if (!session || !userId) return;

            const filteredData = pick(data, [
               "channelId",
               "guildId",
               "isAudioDeafened",
               "isAudioMuted",
               "isCameraOn",
               "isCameraInverted",
               "isScreenSharing",
               "isAudioStreaming",
            ]);
            // Older clients do not send the inversion flag.
            filteredData.isCameraInverted = data.isCameraInverted === true;

            const previousState = this.voiceManager.getVoiceState(userId);
            const { channelId, guildId } = filteredData;
            if (channelId) {
               if (previousState?.channelId === channelId && previousState.sessionId === session.sessionId) {
                  if (previousState.guildId !== guildId) return;
               } else {
                  const ctx = await loadChannelContext(userId, channelId);
                  if (!ctx || !session.isSubscribed(channelId)) return;

                  if (ctx.kind === "guild") {
                     if (ctx.type !== ChannelType.GUILD_VOICE || ctx.guildId !== guildId) return;
                     if (!hasPermission(computeChannelPermissions(ctx), P.VIEW_CHANNEL)) return;
                     if (ctx.timedOutUntil && ctx.timedOutUntil > new Date()) return;
                  } else if (guildId !== null || (ctx.type !== ChannelType.DM && ctx.type !== ChannelType.GROUP_DM)) return;
               }
            } else {
               filteredData.guildId = null;
            }

            this.voiceManager.updateVoiceState({ userId, ...filteredData, sessionId: session.sessionId });

            const tokenExpired = (this.voiceTokenExpiresAt.get(session.sessionId) ?? 0) <= Date.now();
            const needsToken =
               filteredData.channelId &&
               (previousState?.channelId !== filteredData.channelId || previousState?.sessionId !== session.sessionId || tokenExpired);

            // If the new place is a valid channel and is not the same as before
            if (needsToken && channelId) {
               const token = await createToken("voice", { userId, channelId, guildId }, CONSTANTS.VOICE_TOKEN_EXPIRE_TIME);
               dispatchToTopic(session.sessionId, "voice_server_update", { token });
               this.voiceTokenExpiresAt.set(session.sessionId, Date.now() + CONSTANTS.VOICE_TOKEN_EXPIRE_TIME_MS);
            }

            const newState = this.voiceManager.getVoiceState(userId);
            if (!newState?.channelId) {
               this.voiceTokenExpiresAt.delete(session.sessionId);
            }
         } catch (e) {
            recordSpanError(e);
            throw e;
         }
      });
   }

   private handleUpdatePresence(session: ClientSession, data: GatewayUpdatePresenceData) {
      return analytics.startActiveSpan("gateway.handleUpdatePresence", (span) => {
         span.setAttributes({
            ...session.getDefaultAttributes(),
            "params.status": data.status,
            "params.activities_count": data.activities?.length ?? 0,
         });

         try {
            const userId = session.user?.id;

            // Make sure the status is valid.
            if (["invisible", "online", "dnd", "idle"].includes(data.status) && userId) {
               this.presenceManager.updateUserPresence(userId, {
                  session: session,
                  status: data.status,
                  activities: data.activities,
                  overallStatus: data.overallStatus,
               });
            }
         } catch (e) {
            recordSpanError(e);
            throw e;
         }
      });
   }
}
