import { hasPermission, P, type APIPatchGuildRolePositionJSONBody, type Snowflake } from "@huginnjs/shared";

import type { GuildActor } from "./types";

export function canEditRole(actor: GuildActor, role: { position: number; permissions: bigint }, next = role.permissions) {
   if (actor.isOwner) return true;
   if (!hasPermission(actor.permissions, P.MANAGE_ROLES)) return false;
   if (role.position >= actor.topPosition) return false;
   const changed = role.permissions ^ next;
   // admins hold everything; others may only toggle bits they have
   return hasPermission(actor.permissions, P.ADMINISTRATOR) || (changed & ~actor.permissions) === 0n;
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
