import { analytics, ChannelType, CONSTANTS, idFix, InviteType, recordSpanError, snowflake, type Snowflake, WorkerID } from "@huginnjs/shared";

import { Prisma } from "#prisma/client";
import { DBErrorType } from "#types";

import {
   type ChannelArgs,
   type ChannelPayload,
   type GuildArgs,
   type GuildPayload,
   selectGuildChannel,
   selectGuildDefaults,
   selectInviteDefaults,
   selectGuildSnapshot,
} from "./common";
import { assertCondition, assertExists, assertId, assertObj } from "./error";

type GuildChannelType = ChannelType.GUILD_TEXT | ChannelType.GUILD_CATEGORY;

export async function lockGuild(tx: Pick<Prisma.TransactionClient, "$queryRaw">, guildId: bigint) {
   const [guild] = await tx.$queryRaw<{ id: bigint }[]>`
      SELECT id FROM "Guild" WHERE id = ${guildId} FOR UPDATE
   `;
   assertObj("lockGuild", guild, DBErrorType.NULL_GUILD, guildId.toString());
   return guild;
}

export const guildExtension = Prisma.defineExtension((client) => {
   return client.$extends({
      model: {
         guild: {
            getById<Args extends GuildArgs>(guildId: Snowflake, args?: Args): Promise<GuildPayload<Args> | null> {
               return analytics.startActiveSpan("db.guild.getById", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  assertId("guild.getById", guildId);

                  try {
                     const guild = await client.guild.findUnique({ ...args, where: { id: BigInt(guildId) } });
                     return idFix(guild) as GuildPayload<Args> | null;
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getUserGuilds<Args extends GuildArgs>(userId: Snowflake, args?: Args): Promise<GuildPayload<Args>[]> {
               return analytics.startActiveSpan("db.guild.getUserGuilds", async (span) => {
                  span.setAttribute("query.user.id", userId);
                  assertId("guild.getUserGuilds", userId);

                  try {
                     const guilds = await client.guild.findMany({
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
               return analytics.startActiveSpan("db.guild.getUserMemberships", async (span) => {
                  span.setAttribute("query.user.id", userId);
                  assertId("guild.getUserMemberships", userId);

                  try {
                     const memberships = await client.guildMember.findMany({
                        where: { userId: BigInt(userId) },
                        select: {
                           joinedAt: true,
                           guild: { select: selectGuildSnapshot },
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
               return analytics.startActiveSpan("db.guild.getChannels", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  assertId("guild.getChannels", guildId);

                  try {
                     const channels = await client.channel.findMany({ ...args, where: { guildId: BigInt(guildId) } });
                     return idFix(channels) as ChannelPayload<Args>[];
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            getGuildInvites(guildId: Snowflake) {
               return analytics.startActiveSpan("db.guild.getGuildInvites", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.getGuildInvites";
                  assertId(methodName, guildId);

                  try {
                     const guild = await client.guild.findUniqueOrThrow({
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
                     await assertExists(e, methodName, DBErrorType.NULL_GUILD, [guildId]);
                     throw e;
                  }
               });
            },
            createGuild(ownerId: Snowflake, name: string) {
               return analytics.startActiveSpan("db.guild.createGuild", async (span) => {
                  span.setAttribute("query.user.id", ownerId);
                  assertId("guild.createGuild", ownerId);

                  try {
                     const userId = BigInt(ownerId);
                     const guildId = snowflake.generate(WorkerID.GUILD);

                     const guild = await client.guild.create({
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
                              create: {
                                 id: snowflake.generate(WorkerID.CHANNEL),
                                 name: "general",
                                 type: ChannelType.GUILD_TEXT,
                                 readStates: { create: { userId } },
                              },
                           },
                        },
                        select: {
                           ...selectGuildSnapshot,
                           channels: {
                              where: { type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_CATEGORY] } },
                              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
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
            editGuild(guildId: Snowflake, name: string) {
               return analytics.startActiveSpan("db.guild.editGuild", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.editGuild";
                  assertId(methodName, guildId);

                  try {
                     const [guild] = await client.guild.updateManyAndReturn({
                        where: { id: BigInt(guildId) },
                        data: { name },
                        select: selectGuildDefaults,
                     });
                     assertObj(methodName, guild, DBErrorType.NULL_GUILD, guildId);

                     return idFix(guild);
                  } catch (e) {
                     recordSpanError(e);
                     throw e;
                  }
               });
            },
            deleteGuild(guildId: Snowflake) {
               return analytics.startActiveSpan("db.guild.deleteGuild", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.deleteGuild";
                  assertId(methodName, guildId);

                  try {
                     return await client.$transaction(async (tx) => {
                        const guild = await lockGuild(tx, BigInt(guildId));
                        assertObj(methodName, guild, DBErrorType.NULL_GUILD, guildId);

                        const channels = await tx.channel.findMany({ where: { guildId: guild.id }, select: { id: true } });
                        await tx.guild.delete({ where: { id: guild.id } });
                        return { id: guild.id.toString(), channels: idFix(channels) };
                     });
                  } catch (error) {
                     recordSpanError(error);
                     await assertExists(error, methodName, DBErrorType.NULL_GUILD, [guildId]);
                     throw error;
                  }
               });
            },
            leaveGuild(guildId: Snowflake, memberId: Snowflake) {
               return analytics.startActiveSpan("db.guild.leave", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": memberId });
                  const methodName = "guild.leaveGuild";
                  assertId(methodName, guildId, memberId);

                  try {
                     return await client.$transaction(async (tx) => {
                        const id = BigInt(guildId);
                        const userId = BigInt(memberId);
                        const guild = await lockGuild(tx, id);
                        assertObj(methodName, guild, DBErrorType.NULL_GUILD, guildId);

                        const removed = await tx.guildMember.deleteMany({ where: { guildId: id, userId } });
                        assertCondition(methodName, removed.count === 0, DBErrorType.NULL_GUILD, guildId);

                        await tx.readState.deleteMany({ where: { userId, channel: { guildId: id } } });
                        const channels = await tx.channel.findMany({ where: { guildId: guild.id }, select: { id: true } });
                        return { id: guild.id.toString(), channels: idFix(channels) };
                     });
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            createChannel(guildId: Snowflake, type: GuildChannelType, name: string, categoryId?: Snowflake | null) {
               return analytics.startActiveSpan("db.guild.createChannel", async (span) => {
                  span.setAttribute("query.guild.id", guildId);
                  const methodName = "guild.createChannel";
                  assertId(methodName, guildId);
                  if (categoryId != null) assertId(methodName, categoryId);

                  try {
                     return await client.$transaction(async (tx) => {
                        const id = BigInt(guildId);
                        // Serialize read state creation with guild joins and leaves.
                        const guild = await lockGuild(tx, id);
                        assertObj(methodName, guild, DBErrorType.NULL_GUILD, guildId);

                        const parentId = categoryId == null ? null : BigInt(categoryId);
                        if (parentId !== null) {
                           if (type !== ChannelType.GUILD_TEXT) return null;
                           const category = await tx.channel.findUniqueOrThrow({
                              where: { id: parentId, guildId: id, type: ChannelType.GUILD_CATEGORY },
                              select: { id: true },
                           });
                           if (!category) return null;
                        }

                        const channel = await tx.channel.create({
                           data: { id: snowflake.generate(WorkerID.CHANNEL), type, name, guildId: id, parentId },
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
                     if (categoryId) await assertExists(error, methodName, DBErrorType.NULL_CHANNEL, [categoryId]);
                     throw error;
                  }
               });
            },
            editChannel(guildId: Snowflake, channelId: Snowflake, name?: string, parentId?: null) {
               return analytics.startActiveSpan("db.guild.editChannel", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId });
                  const methodName = "guild.editChannel";
                  assertId(methodName, guildId, channelId);

                  try {
                     const [channel] = await client.channel.updateManyAndReturn({
                        where: {
                           id: BigInt(channelId),
                           guildId: BigInt(guildId),
                           type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_CATEGORY] },
                        },
                        data: { name, parentId },
                        select: selectGuildChannel,
                     });
                     assertObj(methodName, channel, DBErrorType.NULL_CHANNEL, channelId);

                     return idFix(channel);
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            deleteChannel(guildId: Snowflake, channelId: Snowflake, type: GuildChannelType) {
               return analytics.startActiveSpan("db.guild.deleteChannel", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId });
                  const methodName = "guild.deleteChannel";
                  assertId(methodName, guildId, channelId);

                  try {
                     return await client.$transaction(async (tx) => {
                        const dbGuildId = BigInt(guildId);
                        const id = BigInt(channelId);
                        // Serialize with guild channel creation so deleting a category reports every detached child.
                        const guild = await lockGuild(tx, dbGuildId);
                        assertObj(methodName, guild, DBErrorType.NULL_CHANNEL, channelId);

                        const detached =
                           type === ChannelType.GUILD_CATEGORY
                              ? await tx.channel.updateManyAndReturn({
                                   where: { guildId: dbGuildId, parentId: id, type: ChannelType.GUILD_TEXT },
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
