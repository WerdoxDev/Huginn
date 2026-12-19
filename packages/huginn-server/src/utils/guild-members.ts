import type { Context } from "elysia";

import { createErrorFactory, createHuginnError, invalidBody, missingAccess, missingPermission } from "@huginn/backend-shared";
import { assertId, lockGuild, prismaBase, selectGuildMember } from "@huginn/backend-shared/database";
import { computePermissions, Errors, hasPermission, idFix, P, type Snowflake } from "@huginnjs/shared";

import { gateway } from "#server";

import { dispatchToTopic } from "./gateway-utils";
import { filterGuildMember } from "./helpers";
import { loadGuildContext } from "./permissions";
import { canEditRole } from "./permissions-hierarchy";

type RoleChange = { kind: "replace"; ids: Snowflake[] } | { kind: "add" | "remove"; id: Snowflake };

export async function updateGuildMember(
   actorId: Snowflake,
   guildId: Snowflake,
   memberId: Snowflake,
   change: { nick?: string | null; roles?: RoleChange },
   status: Context["status"],
) {
   const { nick, roles } = change;
   const requestedIds = roles?.kind === "replace" ? roles.ids : roles ? [roles.id] : [];
   assertId("updateGuildMember", guildId, memberId, ...requestedIds);

   const requestedRoles = new Set(requestedIds.map((id) => BigInt(id)));
   const dbGuildId = BigInt(guildId);
   const dbMemberId = BigInt(memberId);
   const topic = dbGuildId.toString();
   if (requestedRoles.has(dbGuildId)) return missingPermission(status);
   if (requestedRoles.size !== requestedIds.length) return invalidBody(status);

   const update = async () => {
      const result = await prismaBase.$transaction(async (tx) => {
         await lockGuild(tx, dbGuildId);

         const ctx = await loadGuildContext(actorId, topic, tx);
         if (!ctx) return missingAccess(status);

         const permissions = computePermissions(ctx);
         const actor = { permissions, isOwner: ctx.ownerId === actorId, topPosition: ctx.topPosition };
         const required = (roles ? P.MANAGE_ROLES : 0n) | (nick !== undefined ? P.MANAGE_NICKNAMES : 0n);
         if (!hasPermission(permissions, required)) return missingPermission(status);

         const memberKey = { guildId: dbGuildId, userId: dbMemberId };
         const where = { guildId_userId: memberKey };
         const member = await tx.guildMember.findUnique({
            where,
            select: {
               ...selectGuildMember,
               roles: { ...selectGuildMember.roles, select: { roleId: true, role: { select: { position: true } } } },
            },
         });
         if (!member) return createHuginnError(createErrorFactory(Errors.unknownMember(memberId)), status, "Not Found");

         const targetId = dbMemberId.toString();
         if (!actor.isOwner && targetId !== actorId) {
            const targetPosition = Math.max(0, ...member.roles.map(({ role }) => role.position));
            if (targetId === ctx.ownerId || targetPosition >= actor.topPosition) return missingPermission(status);
         }

         let added: bigint[] = [];
         let removed: bigint[] = [];
         if (roles) {
            const currentRoles = new Set(member.roles.map(({ roleId }) => roleId));
            if (roles.kind !== "remove") added = [...requestedRoles].filter((id) => !currentRoles.has(id));
            if (roles.kind !== "add") {
               removed = [...currentRoles].filter((id) => (roles.kind === "remove" ? requestedRoles.has(id) : !requestedRoles.has(id)));
            }

            const affectedIds = roles.kind === "replace" ? [...added, ...removed] : [...requestedRoles];
            const affected = await tx.guildRole.findMany({
               where: { guildId: dbGuildId, id: { in: affectedIds } },
               select: { id: true, permissions: true, position: true },
            });
            if (affected.length !== affectedIds.length) {
               const unknownId = affectedIds.find((id) => !affected.some((role) => role.id === id));
               return createHuginnError(createErrorFactory(Errors.unknownRole(unknownId?.toString())), status, "Not Found");
            }

            const granting = new Set(added);
            // Assigning a role grants all of its permission bits.
            if (affected.some((role) => !canEditRole(actor, role, granting.has(role.id) ? 0n : role.permissions))) {
               return missingPermission(status);
            }
         }

         if (!added.length && !removed.length && (nick === undefined || nick === member.nick)) {
            return { member, changed: false };
         }

         const updated = await tx.guildMember.update({
            where,
            data: {
               nick,
               roles: {
                  deleteMany: removed.length ? { roleId: { in: removed } } : undefined,
                  createMany: added.length ? { data: added.map((roleId) => ({ roleId })) } : undefined,
               },
            },
            select: selectGuildMember,
         });
         return { member: updated, changed: true };
      });

      if (!("member" in result)) return result;

      const member = filterGuildMember(idFix(result.member));
      if (result.changed) dispatchToTopic(topic, "guild_member_update", { guildId: topic, member });
      return member;
   };

   return roles ? gateway.updateGuildVisibility(topic, update) : update();
}
