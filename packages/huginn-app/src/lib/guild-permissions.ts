import {
   type APIGuildChannel,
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

export function getGuildPermissions(guild: AppGuild, member?: AppGuildMember, channel?: APIGuildChannel) {
   const everyone = guild.roles.find((role) => role.id === guild.id);

   if (!member || !everyone) return;

   const context = {
      guildId: guild.id,
      ownerId: guild.ownerId,
      userId: member.userId,
      everyone: BigInt(everyone.permissions),
      roles: guild.roles
         .filter((role) => role.id !== guild.id && member.roles.includes(role.id))
         .map((role) => ({ id: role.id, permissions: BigInt(role.permissions) })),
      permissionOverwrites: channel ? getChannelOverwrites(channel) : [],
      timedOutUntil: member.timedOutUntil ? new Date(member.timedOutUntil) : null,
   };

   return channel ? computeChannelPermissions({ kind: "guild", ...context }) : computePermissions(context);
}

export function getGuildMenuPermissions(guild: AppGuild, userId?: Snowflake, member?: AppGuildMember) {
   const isOwner = userId === guild.ownerId;
   const permissions = getGuildPermissions(guild, member) ?? 0n;
   const canOpenSettings = isOwner || hasPermission(permissions, P.MANAGE_GUILD) || hasPermission(permissions, P.MANAGE_ROLES);

   function canInvite(channel: APIGuildChannel) {
      if (channel.type !== ChannelType.GUILD_TEXT) return false;
      if (isOwner) return true;

      const permissions = getGuildPermissions(guild, member, channel) ?? 0n;
      return hasPermission(permissions, P.VIEW_CHANNEL) && hasPermission(permissions, P.CREATE_INVITE);
   }

   function canManageChannel(channel: APIGuildChannel) {
      if (isOwner) return true;

      const permissions = getGuildPermissions(guild, member, channel) ?? 0n;
      return hasPermission(permissions, P.VIEW_CHANNEL) && hasPermission(permissions, P.MANAGE_CHANNELS);
   }

   return { isOwner, canOpenSettings, canInvite, canManageChannel };
}

export function canViewGuildChannel(guild: AppGuild, channel: APIGuildChannel, member?: AppGuildMember) {
   const permissions = getGuildPermissions(guild, member, channel);

   // Partial REST guilds may only have the channel list already filtered by the instance.
   return permissions === undefined || hasPermission(permissions, P.VIEW_CHANNEL);
}
