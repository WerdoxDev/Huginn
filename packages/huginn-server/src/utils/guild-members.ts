import type { Context } from "elysia";

import { invalidBody, missingAccess, missingPermission, singleError } from "@huginn/backend-shared";
import { assertId, lockGuild, prismaBase, selectGuildMember } from "@huginn/backend-shared/database";
import {
   canEditGuildMember,
   checkMemberRoleChange,
   planMemberRoleChange,
   computePermissions,
   Errors,
   hasPermission,
   idFix,
   P,
   type Snowflake,
} from "@huginnjs/shared";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuildMember } from "#utils/helpers";
import { loadGuildContext } from "#utils/permissions";

type RoleChange = { kind: "replace"; ids: Snowflake[] } | { kind: "add" | "remove"; id: Snowflake };

export async function updateGuildMember(
   actorId: Snowflake,
   guildId: Snowflake,
   memberId: Snowflake,
   change: { nick?: string | null; roles?: RoleChange; timedOutUntil?: Date | null },
   status: Context["status"],
) {
   const { nick, roles, timedOutUntil } = change;
   const requestedIds = roles?.kind === "replace" ? roles.ids : roles ? [roles.id] : [];
   assertId("updateGuildMember", guildId, memberId, ...requestedIds);

   const dbGuildId = BigInt(guildId);
   const roleIds = new Set(requestedIds.map((id) => BigInt(id)));
   if (roleIds.has(dbGuildId)) return missingPermission(status);
   if (roleIds.size !== requestedIds.length) return invalidBody(status);

   const topic = dbGuildId.toString();
   const userId = BigInt(memberId);
   const where = { guildId_userId: { guildId: dbGuildId, userId } };

   const save = () =>
      prismaBase.$transaction(async (tx) => {
         await lockGuild(tx, dbGuildId);

         const ctx = await loadGuildContext(actorId, topic, tx);
         if (!ctx) return missingAccess(status);

         const permissions = computePermissions(ctx);
         const required =
            (roles ? P.MANAGE_ROLES : 0n) | (nick !== undefined ? P.MANAGE_NICKNAMES : 0n) | (timedOutUntil !== undefined ? P.MODERATE_MEMBERS : 0n);
         if (!hasPermission(permissions, required)) return missingPermission(status);

         const member = await tx.guildMember.findUnique({
            where,
            select: {
               ...selectGuildMember,
               roles: { ...selectGuildMember.roles, select: { roleId: true, role: { select: { position: true, permissions: true } } } },
            },
         });
         if (!member) return singleError(Errors.unknownGuildMember(memberId), status, "Not Found");

         const actor = { permissions, isOwner: ctx.ownerId === actorId, topPosition: ctx.topPosition };
         const targetId = userId.toString();
         const target = {
            isOwner: targetId === ctx.ownerId,
            isSelf: targetId === actorId,
            topPosition: Math.max(0, ...member.roles.map(({ role }) => role.position)),
         };
         if (!canEditGuildMember(actor, target)) return missingPermission(status);

         if (timedOutUntil !== undefined && target.isSelf) return missingPermission(status);
         if (timedOutUntil) {
            const targetPermissions = member.roles.reduce((mask, { role }) => mask | role.permissions, ctx.everyone);
            if (hasPermission(targetPermissions, P.ADMINISTRATOR)) return missingPermission(status);
         }

         const rolePlan = roles && planMemberRoleChange(new Set(member.roles.map(({ roleId }) => roleId)), roleIds, roles.kind);
         if (rolePlan) {
            const affectedRoles = await tx.guildRole.findMany({
               where: { guildId: dbGuildId, id: { in: rolePlan.affectedIds } },
               select: { id: true, permissions: true, position: true },
            });
            const failure = checkMemberRoleChange(actor, rolePlan, affectedRoles);
            if (failure?.error === "unknownRole") return singleError(Errors.unknownRole(failure.roleId), status, "Not Found");
            if (failure) return missingPermission(status);
            if (timedOutUntil && affectedRoles.some((role) => hasPermission(role.permissions, P.ADMINISTRATOR))) return missingPermission(status);
         }

         const added = rolePlan?.added ?? [];
         const removed = rolePlan?.removed ?? [];
         const nickChanged = nick !== undefined && nick !== member.nick;
         const timeoutChanged = timedOutUntil !== undefined && timedOutUntil?.getTime() !== member.timedOutUntil?.getTime();
         if (!added.length && !removed.length && !nickChanged && !timeoutChanged) {
            return { member, changed: false };
         }

         const updated = await tx.guildMember.update({
            where,
            data: {
               nick,
               timedOutUntil,
               roles: {
                  deleteMany: removed.length ? { roleId: { in: removed } } : undefined,
                  createMany: added.length ? { data: added.map((roleId) => ({ roleId })) } : undefined,
               },
            },
            select: selectGuildMember,
         });
         return { member: updated, changed: true };
      });

   const update = async () => {
      const result = await save();
      if (!("member" in result)) return result;

      const member = filterGuildMember(idFix(result.member));
      // Publish before the gateway refreshes subscriptions for a role change.
      if (result.changed) {
         dispatchToTopic(topic, "guild_member_update", { guildId: topic, member });
         if (!roles) gateway.channelMemberListManager.refreshGuild(topic);
      }
      return { member };
   };

   return roles ? gateway.updateGuildVisibility(topic, update) : update();
}
