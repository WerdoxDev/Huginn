import { createErrorFactory, createHuginnError, missingAccess, missingPermission } from "@huginn/backend-shared";
import { assertId, lockGuild, prismaBase } from "@huginn/backend-shared/database";
import { computePermissions, Errors } from "@huginnjs/shared";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { loadGuildContext, permissionGuard } from "#utils/permissions";
import { canEditRole } from "#utils/permissions-hierarchy";

export const deleteGuildRole = new Elysia().use(permissionGuard()).delete(
   "/api/guilds/:guildId/roles/:roleId",
   async ({ guildId, params: { roleId }, userId, status }) => {
      assertId("deleteGuildRole", guildId, roleId);

      const dbGuildId = BigInt(guildId);
      const id = BigInt(roleId);
      if (id === dbGuildId) return missingPermission(status);

      const remove = () =>
         prismaBase.$transaction(async (tx) => {
            if (!(await lockGuild(tx, dbGuildId))) return missingAccess(status);

            const ctx = await loadGuildContext(userId, guildId, tx);
            if (!ctx) return missingAccess(status);

            const where = { id_guildId: { id, guildId: dbGuildId } };
            const role = await tx.guildRole.findUnique({ where, select: { position: true, permissions: true } });
            if (!role) return createHuginnError(createErrorFactory(Errors.unknownRole(roleId)), status);

            const actor = { permissions: computePermissions(ctx), isOwner: ctx.ownerId === userId, topPosition: ctx.topPosition };
            if (!canEditRole(actor, role)) return missingPermission(status);

            const deleted = await tx.guildRole.delete({ where, select: { id: true } });
            return deleted.id.toString();
         });
      const result = await gateway.updateGuildVisibility(guildId, remove);
      if (typeof result !== "string") return result;

      const topic = dbGuildId.toString();
      dispatchToTopic(topic, "guild_role_delete", { guildId: topic, roleId: result });
      return status("No Content");
   },
   { guildPermission: { required: ["MANAGE_ROLES"], inaccessible: "missingAccess" } },
);
