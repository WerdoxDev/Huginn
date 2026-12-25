import { createErrorFactory, createHuginnError, invalidBody, missingAccess, missingPermission } from "@huginn/backend-shared";
import { assertId, lockGuild, prisma } from "@huginn/backend-shared/database";
import { planRoleReorder, computePermissions, Errors, type APIPatchGuildRolePositionResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { loadGuildContext, permissionGuard } from "#utils/permissions";

const schema = t.Array(t.Object({ id: t.String(), position: t.Integer({ minimum: 1 }) }));

export const patchGuildRolePosition = new Elysia().use(permissionGuard()).patch(
   "/api/guilds/:guildId/roles",
   async ({ params, body, status, userId }) => {
      assertId("patchGuildRolePosition", params.guildId, ...body.map((x) => x.id));

      const dbGuildId = BigInt(params.guildId);
      const guildId = dbGuildId.toString();
      const result = await prisma.$transaction(async (tx) => {
         if (!(await lockGuild(tx, dbGuildId))) return missingAccess(status);

         const ctx = await loadGuildContext(userId, guildId, tx);
         if (!ctx) return missingAccess(status);

         const actor = { permissions: computePermissions(ctx), isOwner: ctx.ownerId === userId, topPosition: ctx.topPosition };

         const roles = (
            await tx.guildRole.getRoles(guildId, {
               select: { id: true, position: true },
            })
         ).filter((role) => role.id !== guildId); // filter out @everyone role

         const plan = planRoleReorder(actor, roles, body);
         if ("error" in plan) {
            if (plan.error === "notFound") return createHuginnError(createErrorFactory(Errors.unknownRole(plan.roleId)), status);
            if (plan.error === "missingPermission") return missingPermission(status);
            return invalidBody(status);
         }

         const updates: APIPatchGuildRolePositionResult = [];
         for (const { id, position } of plan.updates) {
            updates.push(await tx.guildRole.editRole(guildId, id, { position }));
         }
         return updates;
      });
      if (!Array.isArray(result)) return result;

      for (const role of result) {
         dispatchToTopic(guildId, "guild_role_update", { guildId, role });
      }
      if (result.length) gateway.channelMemberListManager.refreshGuild(guildId);

      return status("OK", result);
   },
   { body: schema, guildPermission: { required: ["MANAGE_ROLES"], inaccessible: "missingAccess" } },
);
