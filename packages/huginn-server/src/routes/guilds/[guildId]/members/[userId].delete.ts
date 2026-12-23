import { missingAccess, missingPermission, singleError } from "@huginn/backend-shared";
import { assertId, lockGuild, prisma } from "@huginn/backend-shared/database";
import { computePermissions, Errors, hasPermission, P } from "@huginnjs/shared";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { loadGuildContext, permissionGuard } from "#utils/permissions";
import { canEditGuildMember } from "#utils/permissions-hierarchy";

export const deleteGuildMember = new Elysia().use(permissionGuard()).delete(
   "/api/guilds/:guildId/members/:userId",
   async ({ guildId, userId, params, status }) => {
      assertId("deleteGuildMember", params.userId);

      const dbGuildId = BigInt(guildId);
      const topic = dbGuildId.toString();
      const memberId = BigInt(params.userId).toString();
      if (memberId === userId) return missingPermission(status);

      const remove = () =>
         prisma.$transaction(async (tx) => {
            await lockGuild(tx, dbGuildId);

            const ctx = await loadGuildContext(userId, topic, tx);
            if (!ctx) return missingAccess(status);

            const permissions = computePermissions(ctx);
            if (!hasPermission(permissions, P.KICK_MEMBERS)) return missingPermission(status);

            const member = await loadGuildContext(memberId, topic, tx);
            if (!member) return singleError(Errors.unknownGuildMember(memberId), status, "Not Found");

            const actor = { permissions, isOwner: ctx.ownerId === userId, topPosition: ctx.topPosition };
            const target = { isOwner: ctx.ownerId === memberId, isSelf: false, topPosition: member.topPosition };
            if (!canEditGuildMember(actor, target)) return missingPermission(status);

            await tx.guildMember.removeMember(topic, memberId);
            return memberId;
         });

      const result = await gateway.updateGuildVisibility(topic, remove);
      if (typeof result !== "string") return result;

      gateway.removeGroupPresences(topic, result);
      dispatchToTopic(result, "guild_delete", { id: topic });
      return status("No Content");
   },
   { guildPermission: { required: ["KICK_MEMBERS"], inaccessible: "missingAccess" } },
);
