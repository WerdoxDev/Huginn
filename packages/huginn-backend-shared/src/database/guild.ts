import { analytics, ChannelType, CONSTANTS, idFix, InviteType, P, recordSpanError, snowflake, type Snowflake, WorkerID } from "@huginnjs/shared";

import { Prisma } from "#prisma/client";
import { DBErrorType } from "#types";

import {
   type ChannelArgs,
   type ChannelPayload,
   type GuildArgs,
   type GuildPayload,
   selectGatewayGuild,
   selectGuildChannel,
   selectGuildDefaults,
   selectGuildMember,
   selectInviteDefaults,
} from "./common";
import { assertCondition, assertExists, assertId, assertObj } from "./error";

type GuildChannelType = ChannelType.GUILD_TEXT | ChannelType.GUILD_VOICE | ChannelType.GUILD_CATEGORY;

export async function lockGuild(tx: Pick<Prisma.TransactionClient, "$queryRaw">, guildId: bigint) {
   const [guild] = await tx.$queryRaw<{ id: bigint }[]>`
      SELECT id FROM "Guild" WHERE id = ${guildId} FOR UPDATE
   `;
   assertObj("lockGuild", guild, DBErrorType.NULL_GUILD, guildId.toString());
   return guild;
}

// Check VIEW_CHANNEL in reverse overwrite order from computePermissions.
// Timeouts preserve this bit, and role allows win over other role denies.
function channelViewers(gid: bigint, cid: bigint, onlineOnly = false) {
   return Prisma.sql`
      WITH member_roles AS (
         SELECT mr."userId", bit_or(r.permissions) AS permissions,
            bit_or(o.allow) AS allowed, bit_or(o.deny) AS denied
         FROM "GuildMemberRole" mr
         JOIN "GuildRole" r ON r.id = mr."roleId" AND r."guildId" = mr."guildId"
         LEFT JOIN "ChannelOverwrite" o ON o."channelId" = ${cid} AND o."roleId" = r.id
         WHERE mr."guildId" = ${gid} AND mr."roleId" <> ${gid}
            ${onlineOnly ? Prisma.sql`AND mr."userId" IN (SELECT id FROM active)` : Prisma.empty}
         GROUP BY mr."userId"
      )
      SELECT m."userId", m.nick
      FROM "GuildMember" m
      JOIN "Guild" g ON g.id = m."guildId"
      JOIN "Channel" c ON c.id = ${cid} AND c."guildId" = g.id
      JOIN "GuildRole" everyone ON everyone.id = g.id AND everyone."guildId" = g.id
      LEFT JOIN member_roles roles ON roles."userId" = m."userId"
      LEFT JOIN "ChannelOverwrite" eo ON eo."channelId" = c.id AND eo."roleId" = g.id
      LEFT JOIN "ChannelOverwrite" mo ON mo."channelId" = c.id AND mo."userId" = m."userId"
      WHERE m."guildId" = ${gid}
         ${onlineOnly ? Prisma.sql`AND m."userId" IN (SELECT id FROM active)` : Prisma.empty}
         AND CASE
            WHEN m."userId" = g."ownerId" THEN TRUE
            WHEN ((everyone.permissions | COALESCE(roles.permissions, 0)) & ${P.ADMINISTRATOR}) <> 0 THEN TRUE
            WHEN (mo.allow & ${P.VIEW_CHANNEL}) <> 0 THEN TRUE
            WHEN (mo.deny & ${P.VIEW_CHANNEL}) <> 0 THEN FALSE
            WHEN (roles.allowed & ${P.VIEW_CHANNEL}) <> 0 THEN TRUE
            WHEN (roles.denied & ${P.VIEW_CHANNEL}) <> 0 THEN FALSE
            WHEN (eo.allow & ${P.VIEW_CHANNEL}) <> 0 THEN TRUE
            WHEN (eo.deny & ${P.VIEW_CHANNEL}) <> 0 THEN FALSE
            ELSE ((everyone.permissions | COALESCE(roles.permissions, 0)) & ${P.VIEW_CHANNEL}) <> 0
         END
   `;
}

// Bind one PostgreSQL array even when the instance has more online users than the parameter limit.
function snowflakeArray(ids: readonly Snowflake[]) {
   return Prisma.sql`${"{" + ids.join(",") + "}"}::bigint[]`;
}

const memberOrder = Prisma.sql`lower(COALESCE(m.nick, u."displayName", u.username)), m."userId"`;

function offlineMembers(guildId: bigint, channelId: bigint, online: readonly Snowflake[]) {
   return Prisma.sql`
      FROM (${channelViewers(guildId, channelId)}) m
      JOIN "User" u ON u.id = m."userId"
      WHERE NOT EXISTS (SELECT 1 FROM unnest(${snowflakeArray(online)}) AS active(id) WHERE active.id = m."userId")
   `;
}

export const guildExtension = Prisma.defineExtension((client) => {
   return client.$extends({
      model: {
         guild: {
            getById<Args extends GuildArgs>(guildId: Snowflake, args?: Args): Promise<GuildPayload<Args>> {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getById", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.getById";
                  assertId(methodName, guildId);

                  try {
                     const guild = await ctx.findUniqueOrThrow({ ...args, where: { id: BigInt(guildId) } });
                     return idFix(guild) as GuildPayload<Args>;
                  } catch (error) {
                     recordSpanError(error);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_GUILD, [guildId]);
                     throw error;
                  }
               });
            },
            getUserGuilds<Args extends GuildArgs>(userId: Snowflake, args?: Args): Promise<GuildPayload<Args>[]> {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getUserGuilds", async (span) => {
                  span.setAttribute("query.user.id", userId);
                  assertId("guild.getUserGuilds", userId);

                  try {
                     const guilds = await ctx.findMany({
                        ...args,
                        where: { members: { some: { userId: BigInt(userId) } } },
                        orderBy: { id: "asc" },
                     });
                     return idFix(guilds) as GuildPayload<Args>[];
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getUserMemberships(userId: Snowflake) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getUserMemberships", async (span) => {
                  span.setAttribute("query.user.id", userId);
                  assertId("guild.getUserMemberships", userId);

                  try {
                     const memberships = await ctx.$parent.guildMember.findMany({
                        where: { userId: BigInt(userId) },
                        select: {
                           ...selectGuildMember,
                           guild: { select: { ...selectGuildDefaults, _count: { select: { members: true } } } },
                        },
                        orderBy: { guildId: "asc" },
                     });
                     return idFix(memberships);
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getChannels<Args extends ChannelArgs>(guildId: Snowflake, args?: Args): Promise<ChannelPayload<Args>[]> {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getChannels", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  assertId("guild.getChannels", guildId);

                  try {
                     const channels = await ctx.$parent.channel.findMany({ ...args, where: { guildId: BigInt(guildId) } });
                     return idFix(channels) as ChannelPayload<Args>[];
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getChannelViewerIds(guildId: Snowflake, channelId: Snowflake): Promise<bigint[]> {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getChannelViewerIds", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId });
                  assertId("guild.getChannelViewerIds", guildId, channelId);

                  try {
                     const viewers = await ctx.$parent.$queryRaw<{ userId: bigint }[]>`
                        SELECT "userId" FROM (${channelViewers(BigInt(guildId), BigInt(channelId))}) v
                     `;
                     return viewers.map((viewer) => viewer.userId);
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getChannelMentionTokens(
               guildId: Snowflake,
               channelId: Snowflake,
               audience: { everyone: boolean; userIds: Snowflake[]; roleIds: Snowflake[]; onlineIds: Snowflake[] },
            ) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getChannelMentionTokens", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId });
                  assertId("guild.getChannelMentionTokens", guildId, channelId);

                  const gid = BigInt(guildId);
                  try {
                     // Limit permission checks to mentioned members who have registered a device.
                     const rows = await ctx.$parent.$queryRaw<{ id: bigint; tokens: string[]; onlineOnly: boolean }[]>`
                        WITH mentioned AS (
                           SELECT unnest(${snowflakeArray(audience.userIds)}) AS id
                           UNION
                           SELECT "userId" FROM "GuildMemberRole"
                           WHERE "guildId" = ${gid} AND "roleId" = ANY(${snowflakeArray(audience.roleIds)})
                        ), active AS (
                           SELECT n."userId" AS id, n.token, (NOT ${audience.everyone} AND m.id IS NULL) AS "onlineOnly"
                           FROM "NotificationToken" n
                           LEFT JOIN mentioned m ON m.id = n."userId"
                           WHERE ${audience.everyone} OR m.id IS NOT NULL OR n."userId" = ANY(${snowflakeArray(audience.onlineIds)})
                        )
                        SELECT a.id, array_agg(DISTINCT a.token) AS tokens, a."onlineOnly"
                        FROM (${channelViewers(gid, BigInt(channelId), true)}) v
                        JOIN active a ON a.id = v."userId"
                        GROUP BY a.id, a."onlineOnly"
                     `;
                     return idFix(rows);
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getChannelMemberList(guildId: Snowflake, channelId: Snowflake, online: readonly Snowflake[], onlineOnly = false) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getChannelMemberList", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId });
                  assertId("guild.getChannelMemberList", guildId, channelId);

                  const gid = BigInt(guildId);
                  try {
                     // Probe guild size before counting channel viewers, in the same snapshot as the online rows.
                     const total = onlineOnly
                        ? Prisma.sql`NULL::bigint`
                        : Prisma.sql`CASE WHEN NOT EXISTS (
                             SELECT 1 FROM "GuildMember" WHERE "guildId" = ${gid}
                             OFFSET ${CONSTANTS.GATEWAY_MEMBER_LIST_OFFLINE_GUILD_LIMIT}
                          ) THEN (SELECT count(*) FROM (${channelViewers(gid, BigInt(channelId))}) viewers) END`;

                     const rows = await ctx.$parent.$queryRaw<{ total: bigint | null; userId: bigint | null; roleId: bigint | null }[]>`
                        WITH active AS (SELECT unnest(${snowflakeArray(online)}) AS id), summary AS (
                           SELECT ${total} AS total, array_agg(v."userId") AS ids
                           FROM (${channelViewers(gid, BigInt(channelId), true)}) v
                        )
                        SELECT s.total, m."userId", hoist.id AS "roleId"
                        FROM summary s
                        LEFT JOIN LATERAL unnest(s.ids) AS online(id) ON TRUE
                        LEFT JOIN "GuildMember" m ON m."guildId" = ${gid} AND m."userId" = online.id
                        LEFT JOIN "User" u ON u.id = m."userId"
                        LEFT JOIN LATERAL (
                           SELECT r.id, r.position
                           FROM "GuildMemberRole" mr
                           JOIN "GuildRole" r ON r.id = mr."roleId" AND r."guildId" = mr."guildId"
                           WHERE mr."guildId" = ${gid} AND mr."userId" = m."userId" AND r.hoist AND r.id <> ${gid}
                           ORDER BY r.position DESC, r.id
                           LIMIT 1
                        ) hoist ON TRUE
                        ORDER BY hoist.position DESC NULLS LAST, hoist.id, ${memberOrder}
                     `;

                     return {
                        memberCount: rows[0]!.total === null ? null : Number(rows[0]!.total),
                        online: rows.flatMap(({ userId, roleId }) =>
                           userId === null ? [] : [{ userId: userId.toString(), groupId: roleId?.toString() ?? "online" }],
                        ),
                     };
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getOfflineChannelMemberIds(guildId: Snowflake, channelId: Snowflake, online: readonly Snowflake[], offset: number, limit: number) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getOfflineChannelMemberIds", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId });
                  assertId("guild.getOfflineChannelMemberIds", guildId, channelId);

                  try {
                     const rows = await ctx.$parent.$queryRaw<{ userId: bigint }[]>`
                        SELECT m."userId" ${offlineMembers(BigInt(guildId), BigInt(channelId), online)}
                        ORDER BY ${memberOrder}
                        LIMIT ${limit} OFFSET ${offset}
                     `;
                     return rows.map(({ userId }) => userId.toString());
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getOfflineChannelMemberIndex(guildId: Snowflake, channelId: Snowflake, online: readonly Snowflake[], userId: Snowflake) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getOfflineChannelMemberIndex", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId });
                  assertId("guild.getOfflineChannelMemberIndex", guildId, channelId, userId);

                  try {
                     const [row] = await ctx.$parent.$queryRaw<{ offset: bigint }[]>`
                        SELECT ranked."offset" FROM (
                           SELECT m."userId", row_number() OVER (ORDER BY ${memberOrder}) - 1 AS "offset"
                           ${offlineMembers(BigInt(guildId), BigInt(channelId), online)}
                        ) ranked WHERE ranked."userId" = ${BigInt(userId)}
                     `;
                     return row ? Number(row.offset) : undefined;
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getGuildInvites(guildId: Snowflake) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.getGuildInvites", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.getGuildInvites";
                  assertId(methodName, guildId);

                  try {
                     const guild = await ctx.findUniqueOrThrow({
                        where: { id: BigInt(guildId) },
                        select: {
                           invites: {
                              where: { type: InviteType.GUILD, expiresAt: { gt: new Date() } },
                              orderBy: [{ expiresAt: "desc" }, { code: "asc" }],
                              select: selectInviteDefaults,
                           },
                        },
                     });

                     return guild ? idFix(guild.invites) : null;
                  } catch (e) {
                     recordSpanError(e);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_GUILD, [guildId]);
                     throw e;
                  }
               });
            },
            createGuild(ownerId: Snowflake, name: string) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.createGuild", async (span) => {
                  span.setAttribute("query.user.id", ownerId);
                  assertId("guild.createGuild", ownerId);

                  try {
                     const userId = BigInt(ownerId);
                     const guildId = snowflake.generate(WorkerID.GUILD);

                     const guild = await ctx.create({
                        data: {
                           id: guildId,
                           name,
                           ownerId: userId,
                           members: { create: { userId } },
                           roles: {
                              create: {
                                 id: guildId,
                                 name: "@everyone",
                                 permissions: CONSTANTS.DEFAULT_EVERYONE_PERMISSIONS,
                                 position: 0,
                              },
                           },
                           channels: {
                              create: [
                                 {
                                    id: snowflake.generate(WorkerID.CHANNEL),
                                    name: "Text Channels",
                                    type: ChannelType.GUILD_CATEGORY,
                                    children: {
                                       create: {
                                          id: snowflake.generate(WorkerID.CHANNEL),
                                          guildId,
                                          name: "general",
                                          type: ChannelType.GUILD_TEXT,
                                          position: 1,
                                          readStates: { create: { userId } },
                                       },
                                    },
                                 },
                                 {
                                    id: snowflake.generate(WorkerID.CHANNEL),
                                    name: "Voice Channel",
                                    type: ChannelType.GUILD_CATEGORY,
                                    position: 2,
                                    children: {
                                       create: {
                                          id: snowflake.generate(WorkerID.CHANNEL),
                                          guildId,
                                          name: "General",
                                          type: ChannelType.GUILD_VOICE,
                                          position: 3,
                                       },
                                    },
                                 },
                              ],
                           },
                        },
                        select: {
                           ...selectGatewayGuild,
                           channels: {
                              where: { type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_VOICE, ChannelType.GUILD_CATEGORY] } },
                              orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
                              select: selectGuildChannel,
                           },
                        },
                     });
                     return idFix(guild);
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            editGuild(guildId: Snowflake, data: { name?: string; description?: string | null; icon?: string | null; banner?: string | null }) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.editGuild", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.editGuild";
                  assertId(methodName, guildId);

                  try {
                     const guild = await ctx.update({
                        where: { id: BigInt(guildId) },
                        data,
                        select: selectGuildDefaults,
                     });
                     return idFix(guild);
                  } catch (e) {
                     recordSpanError(e);
                     throw e;
                  }
               });
            },
            deleteGuild(guildId: Snowflake) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.deleteGuild", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.deleteGuild";
                  assertId(methodName, guildId);

                  try {
                     return await ctx.$parent.$transaction(async (tx) => {
                        const guild = await lockGuild(tx, BigInt(guildId));
                        assertObj(methodName, guild, DBErrorType.NULL_GUILD, guildId);

                        const channels = await tx.channel.findMany({ where: { guildId: guild.id }, select: { id: true } });
                        await tx.guild.delete({ where: { id: guild.id } });
                        return { id: guild.id.toString(), channels: idFix(channels) };
                     });
                  } catch (error) {
                     recordSpanError(error);
                     await assertExists(ctx.$parent, methodName, DBErrorType.NULL_GUILD, [guildId]);
                     throw error;
                  }
               });
            },
            createChannel(guildId: Snowflake, type: GuildChannelType, name: string, categoryId?: Snowflake | null) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.createChannel", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.createChannel";
                  assertId(methodName, guildId);
                  if (categoryId != null) assertId(methodName, categoryId);

                  try {
                     return await ctx.$parent.$transaction(async (tx) => {
                        const id = BigInt(guildId);
                        // Serialize read state creation with guild joins and leaves.
                        const guild = await lockGuild(tx, id);
                        assertObj(methodName, guild, DBErrorType.NULL_GUILD, guildId);

                        const parentId = categoryId == null ? null : BigInt(categoryId);
                        if (parentId !== null) {
                           if (type === ChannelType.GUILD_CATEGORY) return null;
                           const category = await tx.channel.findUniqueOrThrow({
                              where: { id: parentId, guildId: id, type: ChannelType.GUILD_CATEGORY },
                              select: { id: true },
                           });
                           if (!category) return null;
                        }

                        const { _max } = await tx.channel.aggregate({ where: { guildId: id }, _max: { position: true } });
                        const position = Math.min((_max.position ?? -1) + 1, 2147483647);

                        const channel = await tx.channel.create({
                           data: { id: snowflake.generate(WorkerID.CHANNEL), type, name, guildId: id, parentId, position },
                           select: selectGuildChannel,
                        });

                        if (type === ChannelType.GUILD_TEXT) {
                           await tx.$executeRaw`
                              INSERT INTO "ReadState" ("channelId", "userId")
                              SELECT ${channel.id}, "userId"
                              FROM "GuildMember"
                              WHERE "guildId" = ${id}
                           `;
                        }

                        return idFix(channel);
                     });
                  } catch (error) {
                     recordSpanError(error);
                     if (categoryId) await assertExists(ctx.$parent, methodName, DBErrorType.NULL_CHANNEL, [categoryId]);
                     throw error;
                  }
               });
            },
            deleteChannel(guildId: Snowflake, channelId: Snowflake, type: GuildChannelType) {
               const ctx = Prisma.getExtensionContext(this);

               return analytics.startActiveSpan("db.guild.deleteChannel", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId });
                  const methodName = "guild.deleteChannel";
                  assertId(methodName, guildId, channelId);

                  try {
                     return await ctx.$parent.$transaction(async (tx) => {
                        const dbGuildId = BigInt(guildId);
                        const id = BigInt(channelId);
                        // Serialize with guild channel creation so deleting a category reports every detached child.
                        const guild = await lockGuild(tx, dbGuildId);
                        assertObj(methodName, guild, DBErrorType.NULL_CHANNEL, channelId);

                        const detached =
                           type === ChannelType.GUILD_CATEGORY
                              ? await tx.channel.updateManyAndReturn({
                                   where: { guildId: dbGuildId, parentId: id, type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_VOICE] } },
                                   data: { parentId: null },
                                   select: selectGuildChannel,
                                })
                              : [];
                        const deleted = await tx.channel.deleteMany({ where: { id, guildId: dbGuildId, type } });
                        assertCondition(methodName, deleted.count === 0, DBErrorType.NULL_CHANNEL, channelId);

                        return idFix(detached);
                     });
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
