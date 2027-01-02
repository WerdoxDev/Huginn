import { type APIRole, computePermissions, type Snowflake } from "@huginnjs/shared";
import { getGuildMemberOptions, getGuildRolesOptions, getGuildsOptions } from "@lib/queries";
import { useThisUser } from "@stores/userStore";
import { useQuery } from "@tanstack/react-query";

import type { AppGuildMember } from "@/types";

function getActor(guildId: Snowflake, ownerId: Snowflake, userId: Snowflake, member: AppGuildMember | undefined, roles: APIRole[]) {
   const everyone = roles.find((role) => role.id === guildId);
   const assigned = roles.filter((role) => role.id !== guildId && member?.roles.includes(role.id));
   const permissions = computePermissions({
      guildId,
      ownerId,
      userId,
      everyone: BigInt(everyone?.permissions ?? 0),
      roles: assigned.map((role) => ({ id: role.id, permissions: BigInt(role.permissions) })),
      permissionOverwrites: [],
      timedOutUntil: member?.timedOutUntil ? new Date(member.timedOutUntil) : null,
   });

   return { permissions, isOwner: userId === ownerId, topPosition: Math.max(0, ...assigned.map((role) => role.position)) };
}

export function useGuildRoleList(guildId?: Snowflake) {
   const { data } = useQuery({ ...getGuildRolesOptions(guildId ?? "0"), enabled: !!guildId });
   return data;
}

export function useGuildRoles(guildId: Snowflake) {
   const { user } = useThisUser();
   const { data: guild } = useQuery({ ...getGuildsOptions(), enabled: false, select: (guilds) => guilds.find((item) => item.id === guildId) });
   const roles = useGuildRoleList(guild?.id);
   const { data: member } = useQuery({
      ...getGuildMemberOptions(guildId, user?.id ?? "0"),
      enabled: !!user && user.id !== guild?.ownerId,
   });

   const actor = guild && roles && user && (member || guild.ownerId === user.id) && getActor(guild.id, guild.ownerId, user.id, member, roles);

   return { guild, roles, actor, ownerId: guild?.ownerId };
}
