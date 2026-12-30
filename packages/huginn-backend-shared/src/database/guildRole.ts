import { analytics, idFix, recordSpanError, snowflake, type Snowflake, WorkerID } from "@huginnjs/shared";

import { assertExists, assertObj, selectRoleDefault, type GuildRoleArgs, type GuildRolePayload } from "#database";
import { Prisma } from "#prisma/client";
import { DBErrorType } from "#types";

import { assertId } from "./error";

export const guildRoleExtension = Prisma.defineExtension((client) => {
   return client.$extends({
      model: {
         guildRole: {
            getRoles<Args extends GuildRoleArgs>(guildId: Snowflake, args?: Args): Promise<GuildRolePayload<Args>[]> {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guildRole.getRoles", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guildRole.getRoles";
                  assertId(methodName, guildId);

                  try {
                     const roles = await ctx.findMany({
                        where: { guildId: BigInt(guildId) },
                        orderBy: [{ position: "asc" }, { id: "asc" }],
                        ...args,
                     });
                     assertObj(methodName, roles, DBErrorType.NULL_GUILD, guildId);
                     return idFix(roles) as GuildRolePayload<Args>[];
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getById<Args extends GuildRoleArgs>(guildId: Snowflake, roleId: Snowflake, args?: Args): Promise<GuildRolePayload<Args>> {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guildRole.getById", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.role.id": roleId });
                  const methodName = "guildRole.getById";
                  assertId(methodName, guildId, roleId);

                  try {
                     const role = await ctx.findUniqueOrThrow({
                        ...args,
                        where: { id_guildId: { id: BigInt(roleId), guildId: BigInt(guildId) } },
                     });

                     return idFix(role) as GuildRolePayload<Args>;
                  } catch (e) {
                     recordSpanError(e);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_ROLE, [{ guildId, roleId }]);
                     throw e;
                  }
               });
            },
            // Call within a transaction that holds the guild lock.
            editRole(
               guildId: Snowflake,
               roleId: Snowflake,
               options: {
                  name?: string;
                  permissions?: bigint;
                  color?: string | null;
                  hoist?: boolean;
                  icon?: string | null;
                  mentionable?: boolean;
                  position?: number;
               },
            ) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guildRole.editRole", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.role.id": roleId });
                  const methodName = "guildRole.editRole";
                  assertId(methodName, guildId, roleId);

                  try {
                     const role = await ctx.update({
                        where: { id: BigInt(roleId), guildId: BigInt(guildId) },
                        data: options,
                        select: selectRoleDefault,
                     });

                     return idFix(role);
                  } catch (error) {
                     recordSpanError(error);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_ROLE, [{ guildId, roleId }]);
                     throw error;
                  }
               });
            },
            // Call within a transaction that holds the guild lock.
            createRole(
               guildId: Snowflake,
               options: { name: string; permissions: bigint; color?: string | null; hoist?: boolean; icon: string | null; mentionable?: boolean },
            ) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guildRole.createRole", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  assertId("guildRole.createRole", guildId);

                  try {
                     const id = BigInt(guildId);

                     // Make room for the new role directly above @everyone.
                     const shiftedRoles = await ctx.updateManyAndReturn({
                        where: { guildId: id, position: { gte: 1 } },
                        data: { position: { increment: 1 } },
                        select: selectRoleDefault,
                     });
                     const role = await ctx.create({
                        data: {
                           ...options,
                           permissions: BigInt(options.permissions),
                           id: snowflake.generate(WorkerID.GUILD_ROLE),
                           guildId: id,
                           position: 1,
                        },
                        select: selectRoleDefault,
                     });
                     return idFix({ role, shiftedRoles });
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
         },
      },
   });
});
