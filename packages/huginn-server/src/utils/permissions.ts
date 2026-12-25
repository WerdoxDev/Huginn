import {
   createErrorFactory,
   createHuginnError,
   forbidden,
   missingAccess,
   missingPermission,
   singleError,
   unauthorized,
   verifyJwt,
} from "@huginn/backend-shared";
import { assertId, prisma, prismaBase, selectGuildChannel, type Prisma } from "@huginn/backend-shared/database";
import {
   ChannelType,
   computeChannelPermissions,
   computePermissions,
   Errors,
   hasPermission,
   P,
   type ChannelContext,
   type GuildActor,
   type GuildContext,
   type PermissionName,
   type Snowflake,
} from "@huginnjs/shared";
import { Elysia, t, type Context } from "elysia";

type ChannelOverwrite = { roleId: bigint | null; userId: bigint | null; allow: bigint; deny: bigint };

export function mapPermissionOverwrites(overwrites: ChannelOverwrite[]): GuildContext["permissionOverwrites"] {
   return overwrites.map((o) => ({
      targetType: o.roleId !== null ? "role" : "member",
      targetId: (o.roleId ?? o.userId)!.toString(),
      allow: o.allow,
      deny: o.deny,
   }));
}

export async function loadChannelContext(userId: Snowflake, channelId: Snowflake): Promise<(ChannelContext & { type: number }) | null | undefined> {
   assertId("loadChannelContext", userId, channelId);

   const uid = BigInt(userId);
   const cid = BigInt(channelId);

   const found = await prisma.channel.findUnique({
      where: { id: cid },
      select: { type: true, guildId: true, recipients: { select: { id: true } } },
   });
   if (!found) return undefined;

   if (found.guildId === null) {
      if (!found.recipients.some((r) => r.id === uid)) return null; // not a participant

      // blocking only silences 1:1 DMs, in either direction
      const other = found.type === ChannelType.DM ? found.recipients.find((r) => r.id !== uid)?.id : undefined;
      const blocked =
         other !== undefined &&
         (await prisma.userBlock.count({
            where: {
               OR: [
                  { blockerId: uid, blockedId: other },
                  { blockerId: other, blockedId: uid },
               ],
            },
         })) > 0;

      return { kind: "dm", type: found.type, userId, blocked };
   }

   const contexts = await loadGuildChannelContexts(found.guildId.toString(), channelId, [userId]);
   return contexts.get(uid.toString()) ?? null;
}

type GuildChannelContext = Extract<ChannelContext, { kind: "guild" }> & { type: number };

export async function loadGuildChannelContexts(guildId: Snowflake, channelId: Snowflake, userIds: Snowflake[]) {
   assertId("loadGuildChannelContexts", guildId, channelId, ...userIds);

   const gid = BigInt(guildId);
   const channel = await prisma.channel.findUnique({
      where: { id_guildId: { id: BigInt(channelId), guildId: gid } },
      select: {
         type: true,
         permissionOverwrites: selectGuildChannel.permissionOverwrites,
         guild: {
            select: {
               ownerId: true,
               roles: { where: { id: gid }, select: { permissions: true } },
               members: {
                  where: { userId: { in: userIds.map(BigInt) } },
                  select: {
                     userId: true,
                     timedOutUntil: true,
                     roles: { select: { role: { select: { id: true, permissions: true } } } },
                  },
               },
            },
         },
      },
   });

   const contexts = new Map<Snowflake, GuildChannelContext>();
   if (!channel?.guild || !channel.guild.members.length) return contexts;

   const everyone = channel.guild.roles[0];
   if (!everyone) throw new Error(`Missing @everyone role for guild ${guildId}`);

   const permissionOverwrites = mapPermissionOverwrites(channel.permissionOverwrites);
   const ownerId = channel.guild.ownerId.toString();
   for (const member of channel.guild.members) {
      const userId = member.userId.toString();
      contexts.set(userId, {
         kind: "guild",
         type: channel.type,
         userId,
         guildId: gid.toString(),
         ownerId,
         everyone: everyone.permissions,
         timedOutUntil: member.timedOutUntil,
         roles: member.roles.map(({ role }) => ({ id: role.id.toString(), permissions: role.permissions })),
         permissionOverwrites,
      });
   }

   return contexts;
}

export async function loadGuildContext(
   userId: Snowflake,
   guildId: Snowflake,
   db: Pick<Prisma.TransactionClient, "guild"> | Pick<typeof prisma, "guild"> = prismaBase,
): Promise<GuildContext | null | undefined> {
   assertId("loadGuildContext", userId, guildId);

   const uid = BigInt(userId);
   const gid = BigInt(guildId);

   const guild = await db.guild.findUnique({
      where: { id: gid },
      select: {
         ownerId: true,
         members: { where: { userId: uid }, select: { timedOutUntil: true } },
         roles: { where: { OR: [{ id: gid }, { members: { some: { userId: uid } } }] } },
      },
   });
   if (!guild) return undefined;
   const member = guild.members[0];
   if (!member) return null;

   const roles = guild.roles.filter((r) => r.id !== gid);
   return {
      userId: uid.toString(),
      guildId,
      ownerId: guild.ownerId.toString(),
      everyone: guild.roles.find((r) => r.id === gid)!.permissions,
      roles: roles.map((r) => ({ id: r.id.toString(), permissions: r.permissions })),
      permissionOverwrites: [], // permission overwrites never apply to guild-level actions
      timedOutUntil: member.timedOutUntil,
      topPosition: Math.max(0, ...roles.map((r) => r.position)),
   };
}

export function permissionGuard() {
   return new Elysia({ name: "permission-guard" })
      .use(verifyJwt())
      .as("scoped")
      .macro({
         // "VIEW_CHANNEL" is always required
         channelPermission: (options: {
            required: readonly PermissionName[];
            inaccessible: "missingAccess" | "notFound";
            requireForDirectChannels?: false;
            messageChannel?: boolean;
         }) => ({
            params: t.Object({ channelId: t.String() }, { additionalProperties: true }),
            async resolve({ tokenPayload, params, status }) {
               if (!tokenPayload) return unauthorized(status);

               const unknownChannel = (status: Context["status"], channelId?: Snowflake) => singleError(Errors.unknownChannel(channelId), status, "Not Found");
               const inaccessibleChannel = options.inaccessible === "notFound" ? unknownChannel : missingAccess;

               if (!params || !("channelId" in params) || typeof params.channelId !== "string") {
                  return inaccessibleChannel(status, undefined);
               }

               const userId = tokenPayload.id;
               const { channelId } = params;

               const ctx = await loadChannelContext(userId, channelId);
               if (!ctx) return inaccessibleChannel(status, channelId);

               const permissions = computeChannelPermissions(ctx);
               if (!hasPermission(permissions, P.VIEW_CHANNEL)) return inaccessibleChannel(status);
               const required = ctx.kind === "dm" && options.requireForDirectChannels === false ? [] : options.required;
               if (!required.every((name) => hasPermission(permissions, P[name]))) {
                  return missingPermission(status);
               }

               if (options.messageChannel && ctx.kind === "guild" && ctx.type !== ChannelType.GUILD_TEXT) return missingAccess(status);

               const guildChannelContext = ctx.kind === "guild" ? ctx : undefined;
               return { userId, channelId, permissions, guildId: guildChannelContext?.guildId, guildChannelContext };
            },
         }),
         guildPermission: (options: {
            required: readonly PermissionName[];
            inaccessible: "missingAccess" | "notFound" | "forbidden";
            owner?: "required" | "excluded";
         }) => ({
            params: t.Object({ guildId: t.String() }, { additionalProperties: true }),
            async resolve({ tokenPayload, params, status }) {
               if (!tokenPayload) return unauthorized(status);

               const unknownGuild = (status: Context["status"], guildId?: Snowflake) => singleError(Errors.unknownGuild(guildId), status, "Not Found");
               const inaccessibleGuild = options.inaccessible === "notFound" ? unknownGuild : options.inaccessible === "forbidden" ? forbidden : missingAccess;
               if (!params || !("guildId" in params) || typeof params.guildId !== "string") {
                  return inaccessibleGuild(status);
               }

               const userId = tokenPayload.id;
               const { guildId } = params;

               const ctx = await loadGuildContext(userId, guildId);
               if (!ctx) return inaccessibleGuild(status);

               const isOwner = ctx.ownerId === userId;
               if ((options.owner === "required" && !isOwner) || (options.owner === "excluded" && isOwner)) return inaccessibleGuild(status);

               const permissions = computePermissions(ctx);
               if (!options.required.every((name) => hasPermission(permissions, P[name]))) {
                  return missingPermission(status);
               }

               const actor: GuildActor = { permissions, isOwner, topPosition: ctx.topPosition };
               return { userId, guildId, actor };
            },
         }),
      });
}

export async function checkChannelPermissions(userId: Snowflake, channelId: Snowflake, required: PermissionName[]) {
   const ctx = await loadChannelContext(userId, channelId);
   if (!ctx) return false;
   const permissions = computeChannelPermissions(ctx);
   return required.every((name) => hasPermission(permissions, P[name]));
}

export async function getVisibleChannels(userId: Snowflake, guildId: Snowflake) {
   const uid = BigInt(userId);
   const gid = BigInt(guildId);
   const guild = await prisma.guild.findFirst({
      where: { id: gid, members: { some: { userId: uid } } },
      select: {
         ownerId: true,
         members: { where: { userId: uid }, select: { timedOutUntil: true } },
         roles: { where: { OR: [{ id: gid }, { members: { some: { userId: uid } } }] } },
         channels: {
            where: { type: { in: [ChannelType.GUILD_TEXT, ChannelType.GUILD_VOICE, ChannelType.GUILD_CATEGORY] } },
            select: selectGuildChannel,
            orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
         },
      },
   });
   if (!guild) return null;

   const contextBase = {
      userId: userId.toString(),
      guildId: guildId.toString(),
      ownerId: guild.ownerId.toString(),
      everyone: guild.roles.find((r) => r.id === gid)!.permissions,
      roles: guild.roles.filter((r) => r.id !== gid).map((r) => ({ id: r.id.toString(), permissions: r.permissions })),
      timedOutUntil: guild.members[0]!.timedOutUntil,
   };

   const computed = guild.channels.map(({ ...channel }) => ({
      channel,
      permissions: computeChannelPermissions({
         kind: "guild",
         ...contextBase,
         permissionOverwrites: mapPermissionOverwrites(channel.permissionOverwrites),
      }),
   }));

   // a category also shows up if any channel inside it is visible
   const parents = new Set(computed.filter((c) => hasPermission(c.permissions, P.VIEW_CHANNEL)).map((c) => c.channel.parentId));

   return computed
      .filter((c) => hasPermission(c.permissions, P.VIEW_CHANNEL) || parents.has(c.channel.id))
      .map(({ channel, permissions }) => ({
         ...channel,
         permissions: permissions.toString(),
      }));
}
