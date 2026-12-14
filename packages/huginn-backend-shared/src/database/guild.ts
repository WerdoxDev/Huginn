import { analytics, ChannelType, CONSTANTS, idFix, recordSpanError, snowflake, type Snowflake, WorkerID } from "@huginnjs/shared";

import { Prisma } from "#prisma/client";

import { type ChannelArgs, type ChannelPayload, type GuildArgs, type GuildPayload, selectGuildChannel, selectGuildDefaults, selectPublicUser } from "./common";

type GuildChannelType = ChannelType.GUILD_TEXT | ChannelType.GUILD_CATEGORY;

async function lockOwnedGuild(tx: Pick<Prisma.TransactionClient, "$queryRaw">, guildId: bigint, ownerId: bigint) {
   const [guild] = await tx.$queryRaw<{ id: bigint }[]>`
      SELECT id FROM "Guild" WHERE id = ${guildId} AND "ownerId" = ${ownerId} FOR UPDATE
   `;
   return guild;
}

export const guildExtension = Prisma.defineExtension((client) => {
   return client.$extends({
      model: {
         guild: {
            getById<Args extends GuildArgs>(guildId: Snowflake, args?: Args): Promise<GuildPayload<Args> | null> {
               return analytics.startActiveSpan("db.guild.getById", async (span) => {
                  span.setAttribute("query.guild.id", guildId);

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

                  try {
                     const memberships = await client.guildMember.findMany({
                        where: { userId: BigInt(userId) },
                        select: {
                           joinedAt: true,
                           guild: {
                              select: {
                                 channels: {
                                    where: { type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_CATEGORY] } },
                                    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                                    select: selectGuildChannel,
                                 },
                                 members: {
                                    orderBy: { userId: "asc" },
                                    take: CONSTANTS.GATEWAY_GUILD_CREATE_MEMBER_LIMIT,
                                    select: { joinedAt: true, user: { select: selectPublicUser } },
                                 },
                                 ...selectGuildDefaults,
                              },
                           },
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

                  try {
                     const channels = await client.channel.findMany({ ...args, where: { guildId: BigInt(guildId) } });
                     return idFix(channels) as ChannelPayload<Args>[];
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            createGuild(ownerId: Snowflake, name: string) {
               return analytics.startActiveSpan("db.guild.createGuild", async (span) => {
                  span.setAttribute("query.user.id", ownerId);

                  try {
                     const userId = BigInt(ownerId);
                     const guild = await client.guild.create({
                        data: {
                           id: snowflake.generate(WorkerID.GUILD),
                           name,
                           ownerId: userId,
                           members: { create: { userId } },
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
                           channels: {
                              where: { type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_CATEGORY] } },
                              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                              select: selectGuildChannel,
                           },
                           members: {
                              orderBy: { userId: "asc" },
                              take: CONSTANTS.GATEWAY_GUILD_CREATE_MEMBER_LIMIT,
                              select: { joinedAt: true, user: { select: selectPublicUser } },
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
            editGuild(guildId: Snowflake, ownerId: Snowflake, name: string) {
               return analytics.startActiveSpan("db.guild.editGuild", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": ownerId });

                  try {
                     const [guild] = await client.guild.updateManyAndReturn({
                        where: { id: BigInt(guildId), ownerId: BigInt(ownerId) },
                        data: { name },
                        select: selectGuildDefaults,
                     });
                     if (guild) return idFix(guild);
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            deleteGuild(guildId: Snowflake, ownerId: Snowflake) {
               return analytics.startActiveSpan("db.guild.deleteGuild", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": ownerId });

                  try {
                     return await client.$transaction(async (tx) => {
                        const guild = await lockOwnedGuild(tx, BigInt(guildId), BigInt(ownerId));
                        if (!guild) return;

                        const channels = await tx.channel.findMany({ where: { guildId: guild.id }, select: { id: true } });
                        await tx.guild.delete({ where: { id: guild.id } });
                        return { id: guild.id.toString(), channels: idFix(channels) };
                     });
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            leaveGuild(guildId: Snowflake, memberId: Snowflake) {
               return analytics.startActiveSpan("db.guild.leave", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": memberId });

                  try {
                     return await client.$transaction(async (tx) => {
                        const id = BigInt(guildId);
                        const userId = BigInt(memberId);
                        const [guild] = await tx.$queryRaw<{ id: bigint }[]>`
                           SELECT id FROM "Guild" WHERE id = ${id} AND "ownerId" <> ${userId} FOR UPDATE
                        `;
                        if (!guild) return;

                        const removed = await tx.guildMember.deleteMany({ where: { guildId: id, userId } });
                        if (!removed.count) return;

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
            createChannel(guildId: Snowflake, ownerId: Snowflake, type: GuildChannelType, name: string, categoryId?: Snowflake | null) {
               return analytics.startActiveSpan("db.guild.createChannel", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.user.id": ownerId });

                  try {
                     return await client.$transaction(async (tx) => {
                        const id = BigInt(guildId);
                        // Serialize read state creation with guild joins and leaves.
                        const guild = await lockOwnedGuild(tx, id, BigInt(ownerId));
                        if (!guild) return;

                        const parentId = categoryId == null ? null : BigInt(categoryId);
                        if (parentId !== null) {
                           if (type !== ChannelType.GUILD_TEXT) return null;
                           const category = await tx.channel.findUnique({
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
                     throw error;
                  }
               });
            },
            editChannel(guildId: Snowflake, channelId: Snowflake, ownerId: Snowflake, name?: string, parentId?: null) {
               return analytics.startActiveSpan("db.guild.editChannel", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId, "query.user.id": ownerId });

                  try {
                     const [channel] = await client.channel.updateManyAndReturn({
                        where: {
                           id: BigInt(channelId),
                           guildId: BigInt(guildId),
                           type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_CATEGORY] },
                           guild: { ownerId: BigInt(ownerId) },
                        },
                        data: { name, parentId },
                        select: selectGuildChannel,
                     });
                     if (channel) return idFix(channel);
                  } catch (error) {
                     recordSpanError(error);
                     throw error;
                  }
               });
            },
            deleteChannel(guildId: Snowflake, channelId: Snowflake, ownerId: Snowflake, type: GuildChannelType) {
               return analytics.startActiveSpan("db.guild.deleteChannel", async (span) => {
                  span.setAttributes({ "query.guild.id": guildId, "query.channel.id": channelId, "query.user.id": ownerId });

                  try {
                     return await client.$transaction(async (tx) => {
                        const dbGuildId = BigInt(guildId);
                        const id = BigInt(channelId);
                        // Serialize with guild channel creation so deleting a category reports every detached child.
                        if (!(await lockOwnedGuild(tx, dbGuildId, BigInt(ownerId)))) return;

                        const detached =
                           type === ChannelType.GUILD_CATEGORY
                              ? await tx.channel.updateManyAndReturn({
                                   where: { guildId: dbGuildId, parentId: id, type: ChannelType.GUILD_TEXT },
                                   data: { parentId: null },
                                   select: selectGuildChannel,
                                })
                              : [];
                        const deleted = await tx.channel.deleteMany({ where: { id, guildId: dbGuildId, type } });
                        if (deleted.count) return idFix(detached);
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
