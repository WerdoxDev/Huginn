import { lockGuild, prismaBase, selectGuildMember, type Prisma } from "@huginn/backend-shared/database";
import { computePermissions, hasPermission, P, type Snowflake } from "@huginnjs/shared";

import { loadGuildContext } from "#utils/permissions";
import { canEditGuildMember, checkMemberRoleChange, planMemberRoleChange } from "#utils/permissions-hierarchy";

type UpdateGuildMemberResult =
   | { member: Prisma.GuildMemberGetPayload<{ select: typeof selectGuildMember }>; changed: boolean }
   | { error: "missingAccess" | "missingPermission" }
   | { error: "unknownMember"; memberId: Snowflake }
   | { error: "unknownRole"; roleId: Snowflake };

export function updateGuildMember(
   actorId: Snowflake,
   guildId: bigint,
   memberId: Snowflake,
   change: { nick?: string | null; roles?: { kind: "replace" | "add" | "remove"; ids: ReadonlySet<bigint> } },
): Promise<UpdateGuildMemberResult> {
   const { nick, roles } = change;
   const userId = BigInt(memberId);
   const where = { guildId_userId: { guildId, userId } };

   return prismaBase.$transaction(async (tx): Promise<UpdateGuildMemberResult> => {
      await lockGuild(tx, guildId);

      const ctx = await loadGuildContext(actorId, guildId.toString(), tx);
      if (!ctx) return { error: "missingAccess" };

      const permissions = computePermissions(ctx);
      const required = (roles ? P.MANAGE_ROLES : 0n) | (nick !== undefined ? P.MANAGE_NICKNAMES : 0n);
      if (!hasPermission(permissions, required)) return { error: "missingPermission" };

      const member = await tx.guildMember.findUnique({
         where,
         select: {
            ...selectGuildMember,
            roles: { ...selectGuildMember.roles, select: { roleId: true, role: { select: { position: true } } } },
         },
      });
      if (!member) return { error: "unknownMember", memberId };

      const actor = { permissions, isOwner: ctx.ownerId === actorId, topPosition: ctx.topPosition };
      const targetId = userId.toString();
      const target = {
         isOwner: targetId === ctx.ownerId,
         isSelf: targetId === actorId,
         topPosition: Math.max(0, ...member.roles.map(({ role }) => role.position)),
      };
      if (!canEditGuildMember(actor, target)) return { error: "missingPermission" };

      const rolePlan = roles && planMemberRoleChange(new Set(member.roles.map(({ roleId }) => roleId)), roles.ids, roles.kind);
      if (rolePlan) {
         const affectedRoles = await tx.guildRole.findMany({
            where: { guildId, id: { in: rolePlan.affectedIds } },
            select: { id: true, permissions: true, position: true },
         });
         const failure = checkMemberRoleChange(actor, rolePlan, affectedRoles);
         if (failure) return failure;
      }

      const added = rolePlan?.added ?? [];
      const removed = rolePlan?.removed ?? [];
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
}
