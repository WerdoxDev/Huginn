import type { APIPatchGuildRolePositionJSONBody } from "./api-types";
import type { Snowflake } from "./snowflake";

import { hasPermission, P } from "./permissions";

export type GuildActor = {
   topPosition: number;
   permissions: bigint;
   isOwner: boolean;
};

type GuildRole = { position: number; permissions: bigint };

export function canEditRole(actor: GuildActor, role: GuildRole, next: bigint = role.permissions): boolean {
   if (actor.isOwner) return true;
   if (!hasPermission(actor.permissions, P.MANAGE_ROLES)) return false;
   if (role.position >= actor.topPosition) return false;
   const changed = role.permissions ^ next;
   // admins hold everything; others may only toggle bits they have
   return hasPermission(actor.permissions, P.ADMINISTRATOR) || (changed & ~actor.permissions) === 0n;
}

export function canEditGuildMember(actor: GuildActor, target: { isSelf: boolean; isOwner: boolean; topPosition: number }): boolean {
   return actor.isOwner || target.isSelf || (!target.isOwner && target.topPosition < actor.topPosition);
}

type MemberRoleChangePlan = { added: bigint[]; removed: bigint[]; affectedIds: bigint[] };

export function planMemberRoleChange(current: ReadonlySet<bigint>, requested: ReadonlySet<bigint>, kind: "replace" | "add" | "remove"): MemberRoleChangePlan {
   const added = kind === "remove" ? [] : [...requested].filter((id) => !current.has(id));
   const removed = kind === "add" ? [] : [...current].filter((id) => (kind === "remove" ? requested.has(id) : !requested.has(id)));

   // A single-role request still validates the role when membership already matches.
   const affectedIds = kind === "replace" ? [...added, ...removed] : [...requested];
   return { added, removed, affectedIds };
}

export function canAssignRole(actor: GuildActor, role: GuildRole): boolean {
   return canEditRole(actor, { position: role.position, permissions: 0n }, role.permissions);
}

export function checkMemberRoleChange(
   actor: GuildActor,
   plan: MemberRoleChangePlan,
   roles: (GuildRole & { id: bigint })[],
): { error: "unknownRole"; roleId: Snowflake } | { error: "missingPermission" } | undefined {
   const available = new Set(roles.map(({ id }) => id));
   const unknownId = plan.affectedIds.find((id) => !available.has(id));
   if (unknownId !== undefined) return { error: "unknownRole", roleId: unknownId.toString() };

   const granting = new Set(plan.added);
   const allowed = roles.every((role) => (granting.has(role.id) ? canAssignRole(actor, role) : canEditRole(actor, role)));
   if (!allowed) return { error: "missingPermission" };
}

export type ReorderPlan = { updates: APIPatchGuildRolePositionJSONBody } | { error: "missingPermission" | "duplicate" | "notFound"; roleId?: Snowflake };

export function planRoleReorder(actor: GuildActor, roles: APIPatchGuildRolePositionJSONBody, moves: APIPatchGuildRolePositionJSONBody): ReorderPlan {
   if (!actor.isOwner && !hasPermission(actor.permissions, P.MANAGE_ROLES)) return { error: "missingPermission" };
   const moving = new Set(moves.map((m) => m.id));
   if (moving.size !== moves.length) return { error: "duplicate" };
   const current = new Map(roles.map((r) => [r.id, r.position]));
   if (moves.some((m) => !current.has(m.id))) return { error: "notFound", roleId: moves.find((m) => !current.has(m.id))?.id };

   // current order, minus the moved roles, then drop each moved role into its slot
   const order = [...roles]
      .sort((x, y) => x.position - y.position || (x.id < y.id ? -1 : 1))
      .map((r) => r.id)
      .filter((id) => !moving.has(id));
   for (const m of [...moves].sort((x, y) => x.position - y.position)) {
      order.splice(Math.min(Math.max(m.position, 1), order.length + 1) - 1, 0, m.id);
   }

   // reuse the positions that already exist, so gaps stay and unrelated roles keep theirs
   const slots = roles.map((r) => r.position).sort((x, y) => x - y);
   const updates = order.map((id, i) => ({ id, position: slots[i]! })).filter((u) => current.get(u.id) !== u.position);

   // every role whose position changes (moved OR pushed aside) must start and end below the actor's top role
   if (!actor.isOwner && updates.some((u) => current.get(u.id)! >= actor.topPosition || u.position >= actor.topPosition)) return { error: "missingPermission" };

   return { updates };
}
