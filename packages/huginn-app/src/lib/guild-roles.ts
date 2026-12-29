import type { APIRole, Snowflake } from "@huginnjs/shared";

import type { AppGuildMember } from "@/types";

export function getGuildMemberRoles(guildId: Snowflake, roles: APIRole[], member: AppGuildMember) {
   const assigned = new Set(member.roles);
   return roles.filter((role) => role.id !== guildId && assigned.has(role.id)).sort((a, b) => b.position - a.position);
}

export function getRoleColor(roles: APIRole[]) {
   return roles.find((role) => role.color)?.color ?? undefined;
}
