import { analytics, recordSpanError, type Snowflake } from "@huginnjs/shared";

import { Prisma } from "#prisma/client";
import { DBErrorType } from "#types";

import { assertExists, assertId } from "./error";

export const guildMemberExtension = Prisma.defineExtension((client) => {
   return client.$extends({
      model: {
         guildMember: {
            createMember(guildId: Snowflake, memberId: Snowflake) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guildMember.createMember", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": memberId });
                  const methodName = "guildMember.createMember";
                  assertId(methodName, guildId, memberId);

                  try {
                     const member = await ctx.create({
                        data: { guildId: BigInt(guildId), userId: BigInt(memberId) },
                        select: { joinedAt: true },
                     });

                     return member;
                  } catch (e) {
                     recordSpanError(e);
                     await assertExists(e, methodName, DBErrorType.NULL_GUILD, [guildId]);
                     await assertExists(e, methodName, DBErrorType.NULL_USER, [memberId]);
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
                     await assertExists(e, methodName, DBErrorType.NULL_GUILD_MEMBER, [{ guildId, userId: memberId }]);
                     throw e;
                  }
               });
            },
         },
      },
   });
});
