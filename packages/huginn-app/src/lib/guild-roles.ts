import type { APIRole } from "@huginnjs/shared";

import type { AppGuild, AppGuildMember } from "@/types";

export function getGuildMemberRoles(guild: AppGuild, member: AppGuildMember) {
   const assigned = new Set(member.roles);
   return guild.roles.filter((role) => role.id !== guild.id && assigned.has(role.id)).sort((a, b) => b.position - a.position);
}

export function getRoleColor(roles: APIRole[]) {
   return roles.find((role) => role.color)?.color ?? undefined;
}
