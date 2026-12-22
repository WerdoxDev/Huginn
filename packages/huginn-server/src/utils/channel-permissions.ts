import { invalidBody, missingAccess, missingPermission } from "@huginn/backend-shared";
import { assertId, lockGuild, prisma, selectGuildChannel } from "@huginn/backend-shared/database";
import { ALL, type APIPermissionOverwrite, ChannelType, computeChannelPermissions, hasPermission, idFix, P, PermissionOverwriteType, type Snowflake } from "@huginnjs/shared";
import { t, type Context } from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuildChannel } from "#utils/helpers";
import { loadGuildContext, mapPermissionOverwrites } from "#utils/permissions";

export const channelPermissionSchema = t.Object({
   type: t.Union([t.Literal(PermissionOverwriteType.ROLE), t.Literal(PermissionOverwriteType.MEMBER)]),
   // TODO: use patterns until we find a better way to punish invalid number-as-strings
   allow: t.String({ pattern: "^[0-9]{1,19}$" }),
   deny: t.String({ pattern: "^[0-9]{1,19}$" }),
});

type ChannelOverwrite = { roleId: bigint | null; userId: bigint | null; allow: bigint; deny: bigint };

function overwriteKey(roleId: bigint | null, userId: bigint | null) {
   return roleId !== null ? "role:" + roleId : "member:" + userId;
}

function indexOverwrites(overwrites: ChannelOverwrite[]) {
   return new Map(overwrites.map((o) => [overwriteKey(o.roleId, o.userId), o]));
}

export async function syncCategoryOverwrites(
   tx: Pick<typeof prisma, "channel" | "permissionOverwrite">,
   guildId: bigint,
   categoryId: bigint,
   before: ChannelOverwrite[],
   after: ChannelOverwrite[],
) {
   const previous = indexOverwrites(before);
   const matchesPrevious = (overwrites: ChannelOverwrite[]) =>
      overwrites.length === previous.size &&
      overwrites.every(({ roleId, userId, allow, deny }) => {
         const old = previous.get(overwriteKey(roleId, userId));
         return old?.allow === allow && old.deny === deny;
      });
   if (matchesPrevious(after)) return [];

   const children = await tx.channel.findMany({ where: { guildId, parentId: categoryId }, select: selectGuildChannel });
   const synced = children.filter((child) => matchesPrevious(child.permissionOverwrites));
   if (!synced.length) return [];

   await tx.permissionOverwrite.deleteMany({ where: { guildId, channelId: { in: synced.map((child) => child.id) } } });
   if (after.length) {
      await tx.permissionOverwrite.createMany({
         data: synced.flatMap(({ id }) => after.map((overwrite) => ({ ...overwrite, guildId, channelId: id }))),
      });
   }

   return synced.map((child) => filterGuildChannel(idFix({ ...child, permissionOverwrites: after })));
}

export async function prepareChannelOverwrites(
   tx: Pick<typeof prisma, "guildRole" | "guildMember">,
   guildId: bigint,
   current: bigint,
   existing: ChannelOverwrite[],
   entries: Required<APIPermissionOverwrite>[],
   status: Context["status"],
) {
   const previous = indexOverwrites(existing);
   const roles: bigint[] = [];
   const members: bigint[] = [];
   const overwrites = [];
   let changed = 0n;
   for (const entry of entries) {
      assertId("updateGuildChannels", entry.id);
      const target = BigInt(entry.id);
      const role = entry.type === PermissionOverwriteType.ROLE;
      const allow = BigInt(entry.allow);
      const deny = BigInt(entry.deny);
      if (!hasPermission(ALL, allow | deny) || (allow & deny) !== 0n) return invalidBody(status);

      const roleId = role ? target : null;
      const userId = role ? null : target;
      const key = overwriteKey(roleId, userId);
      const old = previous.get(key);
      changed |= (allow ^ (old?.allow ?? 0n)) | (deny ^ (old?.deny ?? 0n));
      previous.delete(key);

      (role ? roles : members).push(target);
      overwrites.push({ roleId, userId, allow, deny });
   }
   for (const removed of previous.values()) changed |= removed.allow | removed.deny;
   if (!hasPermission(current, changed)) return missingPermission(status);

   // Counts also reject duplicate targets.
   if (roles.length && (await tx.guildRole.count({ where: { guildId, id: { in: roles } } })) !== roles.length) return invalidBody(status);
   if (members.length && (await tx.guildMember.count({ where: { guildId, userId: { in: members } } })) !== members.length) return invalidBody(status);

   return overwrites;
}

export async function updateChannelPermission(
   userId: Snowflake,
   guildId: Snowflake,
   channelId: Snowflake,
   overwriteId: Snowflake,
   overwrite: { type: PermissionOverwriteType; allow: bigint; deny: bigint } | null,
   status: Context["status"],
) {
   assertId("updateChannelPermission", overwriteId);

   const dbGuildId = BigInt(guildId);
   const id = BigInt(channelId);
   const targetId = BigInt(overwriteId);
   const allow = overwrite?.allow ?? 0n;
   const deny = overwrite?.deny ?? 0n;

   const update = () =>
      prisma.$transaction(async (tx) => {
         if (!(await lockGuild(tx, dbGuildId))) return missingAccess(status);

         const ctx = await loadGuildContext(userId, guildId, tx);
         if (!ctx) return missingAccess(status);

         const channelWhere = { id, guildId: dbGuildId };
         const channel = await tx.channel.findUnique({ where: channelWhere, select: { permissionOverwrites: selectGuildChannel.permissionOverwrites } });
         if (!channel) return missingAccess(status);

         const permissionOverwrites = mapPermissionOverwrites(channel.permissionOverwrites);
         const permissions = computeChannelPermissions({ kind: "guild", ...ctx, permissionOverwrites });

         const previous = channel.permissionOverwrites.find((o) => {
            if (!overwrite) return o.roleId === targetId || o.userId === targetId;
            return (overwrite.type === PermissionOverwriteType.ROLE ? o.roleId : o.userId) === targetId;
         });
         const changed = (allow ^ (previous?.allow ?? 0n)) | (deny ^ (previous?.deny ?? 0n));
         if (!hasPermission(permissions, P.VIEW_CHANNEL | P.MANAGE_ROLES | changed)) return missingPermission(status);

         if (!overwrite && !previous) return status("No Content");

         const isRole = overwrite ? overwrite.type === PermissionOverwriteType.ROLE : previous?.roleId === targetId;
         const where = isRole ? { channelId_roleId: { channelId: id, roleId: targetId } } : { channelId_userId: { channelId: id, userId: targetId } };
         if (overwrite) {
            if (isRole) {
               await tx.guildRole.getById(guildId, overwriteId, { select: { id: true } });
            } else {
               await tx.guildMember.getById(guildId, overwriteId, { select: { userId: true } });
            }
         }

         const upsert = {
            where,
            create: isRole ? { roleId: targetId, allow, deny } : { userId: targetId, allow, deny },
            update: { allow, deny },
         };
         const updated = await tx.channel.update({
            where: channelWhere,
            data: { permissionOverwrites: overwrite ? { upsert } : { delete: where } },
            select: selectGuildChannel,
         });

         const result = [filterGuildChannel(idFix(updated))];
         if (updated.type === ChannelType.GUILD_CATEGORY) {
            result.push(...(await syncCategoryOverwrites(tx, dbGuildId, id, channel.permissionOverwrites, updated.permissionOverwrites)));
         }
         return result;
      });

   const result = await gateway.updateGuildVisibility(guildId, update);
   if (!Array.isArray(result)) return result;

   for (const channel of result) {
      dispatchToTopic(channel.id, "channel_update", channel);
   }
   return status("No Content");
}
