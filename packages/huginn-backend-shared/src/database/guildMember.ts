import { analytics, idFix, recordSpanError, type Snowflake } from "@huginnjs/shared";

import { Prisma } from "#prisma/client";
import { DBErrorType } from "#types";

import { type GuildMemberArgs, type GuildMemberPayload, selectGuildMember } from "./common";
import { assertExists, assertId } from "./error";

export const guildMemberExtension = Prisma.defineExtension((client) => {
   return client.$extends({
      model: {
         guildMember: {
            getById<Args extends GuildMemberArgs>(guildId: Snowflake, userId: Snowflake, args?: Args): Promise<GuildMemberPayload<Args>> {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guildMember.getById", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": userId });
                  const methodName = "guildMember.getById";
                  assertId(methodName, guildId, userId);

                  try {
                     const member = await ctx.findUniqueOrThrow({
                        ...args,
                        where: { guildId_userId: { guildId: BigInt(guildId), userId: BigInt(userId) } },
                     });

                     return idFix(member) as GuildMemberPayload<Args>;
                  } catch (e) {
                     recordSpanError(e);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_GUILD_MEMBER, [{ guildId, userId }]);
                     throw e;
                  }
               });
            },
            createMember(guildId: Snowflake, memberId: Snowflake) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guildMember.createMember", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": memberId });
                  const methodName = "guildMember.createMember";
                  assertId(methodName, guildId, memberId);

                  try {
                     const member = await ctx.create({
                        data: { guildId: BigInt(guildId), userId: BigInt(memberId) },
                        select: selectGuildMember,
                     });

                     return idFix(member);
                  } catch (e) {
                     recordSpanError(e);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_GUILD, [guildId]);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_USER, [memberId]);
                     throw e;
                  }
               });
            },

            // Call within a transaction that holds the guild lock.
            removeMember(guildId: Snowflake, memberId: Snowflake) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guildMember.removeMember", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": memberId });
                  const methodName = "guildMember.removeMember";
                  assertId(methodName, guildId, memberId);

                  const id = BigInt(guildId);
                  const userId = BigInt(memberId);

                  try {
                     await ctx.delete({ where: { guildId_userId: { guildId: id, userId } } });

                     await ctx.$parent.readState.deleteMany({ where: { userId, channel: { guildId: id } } });
                  } catch (e) {
                     recordSpanError(e);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_GUILD_MEMBER, [{ guildId, userId: memberId }]);
                     throw e;
                  }
               });
            },
         },
      },
   });
});
