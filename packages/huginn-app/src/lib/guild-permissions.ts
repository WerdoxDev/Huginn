import {
   type APIGuildChannel,
   computeChannelPermissions,
   hasPermission,
   type Overwrite,
   P,
   PermissionOverwriteType,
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

export function canViewGuildChannel(guild: AppGuild, channel: APIGuildChannel, member?: AppGuildMember) {
   const everyone = guild.roles.find((role) => role.id === guild.id);

   // Partial REST guilds may only have the channel list already filtered by the instance.
   if (!member || !everyone) return true;

   const permissions = computeChannelPermissions({
      kind: "guild",
      guildId: guild.id,
      ownerId: guild.ownerId,
      userId: member.userId,
      everyone: BigInt(everyone.permissions),
      roles: guild.roles
         .filter((role) => role.id !== guild.id && member.roles.includes(role.id))
         .map((role) => ({ id: role.id, permissions: BigInt(role.permissions) })),
      permissionOverwrites: getChannelOverwrites(channel),
      timedOutUntil: member.timedOutUntil ? new Date(member.timedOutUntil) : null,
   });

   return hasPermission(permissions, P.VIEW_CHANNEL);
}
