import { analytics, recordSpanError, type Snowflake } from "@huginnjs/shared";

import { Prisma } from "#database";
import { assertCondition, assertId } from "#database";
import { DBErrorType } from "#types";

export const assertExtension = Prisma.defineExtension({
   model: {
      user: {
         async assertUsersExist(methodName: string, userIds: Snowflake[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.user.assertUsersExist", async (span) => {
               span.setAttribute("query.user.count", userIds.length);
               try {
                  assertId(methodName, ...userIds);
                  const foundCount = await ctx.count({
                     where: { id: { in: userIds.map((x) => BigInt(x)) } },
                  });
                  assertCondition(methodName, foundCount !== userIds.length, DBErrorType.NULL_USER, userIds.join(","));
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      channel: {
         async assertChannelsExist(methodName: string, channelIds: Snowflake[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.channel.assertChannelsExist", async (span) => {
               span.setAttribute("query.channel.count", channelIds.length);
               try {
                  assertId(methodName, ...channelIds);
                  const foundCount = await ctx.count({
                     where: { id: { in: channelIds.map((x) => BigInt(x)) } },
                  });
                  assertCondition(methodName, foundCount !== channelIds.length, DBErrorType.NULL_CHANNEL, channelIds.join(","));
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      relationship: {
         async assertRelationshipsExist(methodName: string, relationshipIds: Snowflake[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.relationship.assertRelationshipsExist", async (span) => {
               span.setAttribute("query.relationship.count", relationshipIds.length);
               try {
                  assertId(methodName, ...relationshipIds);
                  const foundCount = await ctx.count({
                     where: { id: { in: relationshipIds.map((x) => BigInt(x)) } },
                  });
                  assertCondition(methodName, foundCount !== relationshipIds.length, DBErrorType.NULL_RELATIONSHIP, relationshipIds.join(","));
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      message: {
         async assertMessagesExist(methodName: string, messageIds: Snowflake[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.message.assertMessagesExist", async (span) => {
               span.setAttribute("query.message.count", messageIds.length);
               try {
                  assertId(methodName, ...messageIds);
                  const foundCount = await ctx.count({
                     where: { id: { in: messageIds.map((x) => BigInt(x)) } },
                  });
                  assertCondition(methodName, foundCount !== messageIds.length, DBErrorType.NULL_MESSAGE, messageIds.join(","));
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      messagePin: {
         async assertMessagePinExist(methodName: string, messageIds: Snowflake[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.messagePin.assertMessagePinExist", async (span) => {
               span.setAttribute("query.message_pin.count", messageIds.length);
               try {
                  assertId(methodName, ...messageIds);
                  const foundCount = await ctx.count({
                     where: { messageId: { in: messageIds.map((x) => BigInt(x)) } },
                  });
                  assertCondition(methodName, foundCount !== messageIds.length, DBErrorType.NULL_MESSAGE_PIN, messageIds.join(","));
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      readState: {
         async assertReadStatesExist(methodName: string, idPairs: { userId: Snowflake; channelId: Snowflake }[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.readState.assertReadStatesExist", async (span) => {
               span.setAttribute("query.read_state.count", idPairs.length);
               try {
                  assertId(methodName, ...idPairs.flatMap((x) => [x.userId, x.channelId]));
                  const foundCount = await ctx.count({
                     where: {
                        channelId: { in: idPairs.map((x) => BigInt(x.channelId)) },
                        userId: { in: idPairs.map((x) => BigInt(x.userId)) },
                     },
                  });
                  assertCondition(
                     methodName,
                     foundCount !== idPairs.length,
                     DBErrorType.NULL_READ_STATE,
                     idPairs.map((x) => `${x.userId}:${x.channelId}`).join(","),
                  );
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      reaction: {
         async assertReactionsExist(methodName: string, idPairs: { userId: Snowflake; messageId: Snowflake; channelId: Snowflake; emojiKey: string }[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.reaction.assertReactionsExist", async (span) => {
               span.setAttribute("query.reaction.count", idPairs.length);
               try {
                  assertId(methodName, ...idPairs.flatMap((x) => [x.userId, x.messageId, x.channelId]));
                  const foundCount = await ctx.count({
                     where: {
                        channelId: { in: idPairs.map((x) => BigInt(x.channelId)) },
                        messageId: { in: idPairs.map((x) => BigInt(x.messageId)) },
                        userId: { in: idPairs.map((x) => BigInt(x.userId)) },
                        emojiKey: { in: idPairs.map((x) => x.emojiKey) },
                     },
                  });
                  assertCondition(
                     methodName,
                     foundCount !== idPairs.length,
                     DBErrorType.NULL_REACTION,
                     idPairs.map((x) => `${x.userId}:${x.messageId}:${x.channelId}:${x.emojiKey}`).join(","),
                  );
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      reactionAggregate: {
         async assertReactionAggregatesExist(methodName: string, idPairs: { messageId: Snowflake; emojiKey: string }[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.reactionAggregate.assertReactionAggregatesExist", async (span) => {
               span.setAttribute("query.reaction_aggregate.count", idPairs.length);
               try {
                  assertId(methodName, ...idPairs.flatMap((x) => [x.messageId]));
                  const foundCount = await ctx.count({
                     where: {
                        messageId: { in: idPairs.map((x) => BigInt(x.messageId)) },
                        emojiKey: { in: idPairs.map((x) => x.emojiKey) },
                     },
                  });
                  assertCondition(
                     methodName,
                     foundCount !== idPairs.length,
                     DBErrorType.NULL_REACTION_AGGREGATE,
                     idPairs.map((x) => `${x.messageId}:${x.emojiKey}`).join(","),
                  );
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      guild: {
         async assertGuildsExist(methodName: string, guildIds: Snowflake[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.guild.assertGuildsExist", async (span) => {
               span.setAttribute("query.guild.count", guildIds.length);
               try {
                  assertId(methodName, ...guildIds);
                  const foundCount = await ctx.count({
                     where: { id: { in: guildIds.map((x) => BigInt(x)) } },
                  });
                  assertCondition(methodName, foundCount !== guildIds.length, DBErrorType.NULL_GUILD, guildIds.join(","));
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      guildRole: {
         async assertRolesExist(methodName: string, idPairs: { guildId: Snowflake; roleId: Snowflake }[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.guildRole.assertRolesExist", async (span) => {
               span.setAttribute("query.guild_role.count", idPairs.length);
               try {
                  assertId(methodName, ...idPairs.flatMap((x) => [x.guildId, x.roleId]));
                  const foundCount = await ctx.count({
                     where: {
                        guildId: { in: idPairs.map((x) => BigInt(x.guildId)) },
                        id: { in: idPairs.map((x) => BigInt(x.roleId)) },
                     },
                  });
                  assertCondition(methodName, foundCount !== idPairs.length, DBErrorType.NULL_ROLE, idPairs.map((x) => `${x.guildId}:${x.roleId}`).join(","));
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
      guildMember: {
         async assertGuildMembersExist(methodName: string, idPairs: { guildId: Snowflake; userId: Snowflake }[]) {
            const ctx = Prisma.getExtensionContext(this);

            return analytics.startActiveSpan("db.guildMember.assertGuildMembersExist", async (span) => {
               span.setAttribute("query.guild_member.count", idPairs.length);
               try {
                  assertId(methodName, ...idPairs.flatMap((x) => [x.guildId, x.userId]));
                  const foundCount = await ctx.count({
                     where: {
                        guildId: { in: idPairs.map((x) => BigInt(x.guildId)) },
                        userId: { in: idPairs.map((x) => BigInt(x.userId)) },
                     },
                  });
                  assertCondition(
                     methodName,
                     foundCount !== idPairs.length,
                     DBErrorType.NULL_GUILD_MEMBER,
                     idPairs.map((x) => `${x.guildId}:${x.userId}`).join(","),
                  );
               } catch (e) {
                  recordSpanError(e);
                  throw e;
               }
            });
         },
      },
   },
});
