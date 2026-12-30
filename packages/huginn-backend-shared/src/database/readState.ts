import { analytics, ChannelType, idFix, recordSpanError, type APIReadStateWithoutUser, type Snowflake } from "@huginnjs/shared";

import { assertExists, assertId, assertObj, type ReadStatePayload, Prisma } from "#database";
import { DBErrorType } from "#types";

export const readStateExtension = Prisma.defineExtension({
   model: {
      readState: {
         async getByUserAndChannelId(userId: Snowflake, channelId: Snowflake) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.readState.getByUserAndChannelId", async (span) => {
               span.setAttributes({ "query.user.id": userId, "query.channel.id": channelId });
               const methodName = "readState.getByUserAndChannelId";
               assertId(methodName, userId, channelId);

               try {
                  const readState = await ctx.findUniqueOrThrow({
                     where: {
                        channelId_userId: { userId: BigInt(userId), channelId: BigInt(channelId) },
                     },
                  });

                  return idFix(readState) as ReadStatePayload<undefined>;
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_READ_STATE, [{ userId, channelId }]);
                  throw e;
               }
            });
         },
         async getUserStates(userId: Snowflake) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.readState.getUserStates", async (span) => {
               span.setAttribute("query.user.id", userId);
               const methodName = "readState.getUserStates";
               assertId(methodName, userId);

               try {
                  const readStates = await ctx.findMany({
                     where: { userId: BigInt(userId) },
                  });

                  span.setAttribute("read_states.count", readStates.length);

                  return idFix(readStates);
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
         async createState(userId: Snowflake, channelId: Snowflake) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.readState.createState", async (span) => {
               span.setAttributes({ "query.user.id": userId, "query.channel.id": channelId });
               const methodName = "readState.createState";
               try {
                  assertId(methodName, userId, channelId);

                  const existing = await ctx.findUnique({
                     where: {
                        channelId_userId: { userId: BigInt(userId), channelId: BigInt(channelId) },
                     },
                  });

                  span.setAttribute("read_state.existing", !!existing);

                  if (existing) return existing;

                  const readState = await ctx.create({
                     data: { userId: BigInt(userId), channelId: BigInt(channelId) },
                  });

                  span.setAttribute("read_state.channel_id", readState.channelId.toString());
                  span.setAttribute("read_state.user_id", readState.userId.toString());

                  return idFix(readState);
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_CHANNEL, [channelId]);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_USER, [userId]);
                  throw e;
               }
            });
         },
         async deleteState(userId: Snowflake, channelId: Snowflake) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.readState.deleteState", async (span) => {
               span.setAttributes({ "query.user.id": userId, "query.channel.id": channelId });
               const methodName = "readState.deleteState";
               try {
                  assertId(methodName, userId, channelId);

                  const deletedReadState = await ctx.delete({
                     where: {
                        channelId_userId: { userId: BigInt(userId), channelId: BigInt(channelId) },
                     },
                  });

                  span.setAttribute("deleted_read_state.channel_id", deletedReadState.channelId.toString());
                  span.setAttribute("deleted_read_state.user_id", deletedReadState.userId.toString());

                  assertObj(methodName, deletedReadState, DBErrorType.NULL_READ_STATE);
                  return idFix(deletedReadState);
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_READ_STATE, [{ userId, channelId }]);
                  throw e;
               }
            });
         },
         async updateLastRead(userId: Snowflake, channelId: Snowflake, lastReadMessageId: Snowflake) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.readState.updateLastRead", async (span) => {
               span.setAttributes({
                  "query.user.id": userId,
                  "query.channel.id": channelId,
                  "query.message.id": lastReadMessageId,
               });
               const methodName = "readState.updateLastRead";
               try {
                  assertId(methodName, userId, channelId, lastReadMessageId);

                  const [updatedReadState] = await ctx.updateManyAndReturn({
                     where: {
                        channelId: BigInt(channelId),
                        userId: BigInt(userId),
                        OR: [{ lastReadMessageId: null }, { lastReadMessageId: { lt: BigInt(lastReadMessageId) } }],
                     },
                     data: { lastReadMessageId: BigInt(lastReadMessageId) },
                  });
                  if (!updatedReadState) return;

                  span.setAttribute("updated_read_state.channel_id", updatedReadState.channelId.toString());
                  span.setAttribute("updated_read_state.user_id", updatedReadState.userId.toString());

                  return idFix(updatedReadState);
               } catch (e) {
                  recordSpanError(e);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_MESSAGE, [lastReadMessageId]);
                  await assertExists(ctx.$parent, methodName, DBErrorType.NULL_READ_STATE, [{ userId, channelId }]);
                  throw e;
               }
            });
         },
         async countUnreadMessages(userId: Snowflake, channelId: Snowflake) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.readState.countUnreadMessages", async (span) => {
               span.setAttributes({ "query.user.id": userId, "query.channel.id": channelId });
               try {
                  const readState = await ctx.getByUserAndChannelId(userId, channelId);

                  span.setAttribute("read_state.last_read_message_id", readState.lastReadMessageId ?? "null");
                  const potentialUnreadMessages = await ctx.$parent.message.findMany({
                     where: { channelId: BigInt(channelId) },
                     skip: 1,
                     cursor: readState.lastReadMessageId ? { id: BigInt(readState.lastReadMessageId) } : undefined,
                     select: { id: true, authorId: true },
                  });

                  span.setAttribute("potential_unread_messages.count", potentialUnreadMessages.length);
                  const unreadCount = potentialUnreadMessages.filter((x) => x.authorId !== BigInt(userId)).length;

                  span.setAttribute("read_state.unread_count", unreadCount);
                  return unreadCount < 0 ? 0 : unreadCount;
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
         async getUserStatesWithUnreadCounts(userId: Snowflake): Promise<APIReadStateWithoutUser[]> {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.readState.getUserStatesWithUnreadCounts", async (span) => {
               span.setAttribute("query.user.id", userId);
               const methodName = "readState.getUserStatesWithUnreadCounts";
               assertId(methodName, userId);

               try {
                  // Single aggregated query replacing the N+1 pattern (one countUnreadMessages per channel).
                  // COUNT returns bigint in PostgreSQL raw queries, so we convert to number.
                  const result = await ctx.$parent.$queryRaw<Array<{ channelId: bigint; lastReadMessageId: bigint | null; unreadCount: bigint }>>`
                     SELECT
                        rs."channelId",
                        rs."lastReadMessageId",
                        COUNT(m."id") AS "unreadCount"
                     FROM "ReadState" rs
                     JOIN "Channel" c ON c.id = rs."channelId"
                     LEFT JOIN "GuildMember" gm ON gm."guildId" = c."guildId" AND gm."userId" = rs."userId"
                     LEFT JOIN "Message" m ON m."channelId" = rs."channelId"
                        AND m."authorId" != rs."userId"
                        AND (
                           (rs."lastReadMessageId" IS NOT NULL AND m."id" > rs."lastReadMessageId") OR
                           (rs."lastReadMessageId" IS NULL AND (gm."joinedAt" IS NULL OR m."timestamp" >= gm."joinedAt"))
                        )
                     WHERE rs."userId" = ${BigInt(userId)}
                        AND (c."guildId" IS NULL OR (c.type = ${ChannelType.GUILD_TEXT} AND gm."userId" IS NOT NULL))
                     GROUP BY rs."channelId", rs."lastReadMessageId"
                  `;

                  span.setAttribute("read_states.count", result.length);

                  return result.map((x) => ({
                     channelId: x.channelId.toString() as Snowflake,
                     lastReadMessageId: (x.lastReadMessageId?.toString() ?? null) as Snowflake | null,
                     unreadCount: Number(x.unreadCount),
                  }));
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
   },
});
