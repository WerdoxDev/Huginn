import {
   type APIGuildChannel,
   type APIRole,
   ChannelType,
   computeChannelPermissions,
   computePermissions,
   hasPermission,
   type Overwrite,
   P,
   PermissionOverwriteType,
   type Snowflake,
} from "@huginnjs/shared";

import type { AppGuild, AppGuildMember } from "@/types";

export function getChannelOverwrites(channel: APIGuildChannel): Overwrite[] {
   return channel.permissionOverwrites.map((overwrite) => ({
      targetType: overwrite.type === PermissionOverwriteType.ROLE ? "role" : "member",
      targetId: overwrite.id ?? channel.guildId,
      allow: BigInt(overwrite.allow ?? 0),
      deny: BigInt(overwrite.deny ?? 0),
   }));
}

export function getOverwriteKey(target: Overwrite) {
   return target.targetType + ":" + target.targetId;
}

// Category sync compares the exact set of targets, even when both masks are zero.
export function compareOverwrites(before: Overwrite[], after: Overwrite[]) {
   if (before === after) return { equal: true, changed: 0n };

   const previous = new Map(before.map((target) => [getOverwriteKey(target), target]));
   let changed = 0n;
   let equal = before.length === after.length;

   for (const target of after) {
      const key = getOverwriteKey(target);
      const old = previous.get(key);
      if (!old) equal = false;
      changed |= (target.allow ^ (old?.allow ?? 0n)) | (target.deny ^ (old?.deny ?? 0n));
      previous.delete(key);
   }
   for (const removed of previous.values()) changed |= removed.allow | removed.deny;

   return { equal: equal && changed === 0n, changed };
}

export function getGuildPermissions(guild: AppGuild, roles: APIRole[] | undefined, member?: AppGuildMember, channel?: APIGuildChannel) {
   if (!member || !roles) return;

   const everyone = roles.find((role) => role.id === guild.id);
   if (!everyone) return;

   const context = {
      guildId: guild.id,
      ownerId: guild.ownerId,
      userId: member.userId,
      everyone: BigInt(everyone.permissions),
      roles: roles
         .filter((role) => role.id !== guild.id && member.roles.includes(role.id))
         .map((role) => ({ id: role.id, permissions: BigInt(role.permissions) })),
      permissionOverwrites: channel ? getChannelOverwrites(channel) : [],
      timedOutUntil: member.timedOutUntil ? new Date(member.timedOutUntil) : null,
   };

   return channel ? computeChannelPermissions({ kind: "guild", ...context }) : computePermissions(context);
}

export function getGuildMenuPermissions(guild: AppGuild, roles: APIRole[] | undefined, userId?: Snowflake, member?: AppGuildMember) {
   const isOwner = userId === guild.ownerId;
   const permissions = getGuildPermissions(guild, roles, member) ?? 0n;
   const canOpenSettings = isOwner || hasPermission(permissions, P.MANAGE_GUILD) || hasPermission(permissions, P.MANAGE_ROLES);
   const canCreateChannel = isOwner || hasPermission(permissions, P.MANAGE_CHANNELS);

   function canInvite(channel: APIGuildChannel) {
      if (channel.type !== ChannelType.GUILD_TEXT) return false;
      if (isOwner) return true;

      const permissions = getGuildPermissions(guild, roles, member, channel) ?? 0n;
      return hasPermission(permissions, P.VIEW_CHANNEL) && hasPermission(permissions, P.CREATE_INVITE);
   }

   function canManageChannel(channel: APIGuildChannel) {
      if (isOwner) return true;

      const permissions = getGuildPermissions(guild, roles, member, channel) ?? 0n;
      return hasPermission(permissions, P.VIEW_CHANNEL) && hasPermission(permissions, P.MANAGE_CHANNELS);
   }

   return { isOwner, canOpenSettings, canCreateChannel, canInvite, canManageChannel };
}

export function canViewGuildChannel(guild: AppGuild, roles: APIRole[] | undefined, channel: APIGuildChannel, member?: AppGuildMember) {
   if (!roles) return false;

   const permissions = getGuildPermissions(guild, roles, member, channel);

   // Partial REST guilds may only have the channel list already filtered by the instance.
   return permissions === undefined || hasPermission(permissions, P.VIEW_CHANNEL);
}
