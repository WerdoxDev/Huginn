import { invalidBody, missingAccess, missingPermission } from "@huginn/backend-shared";
import { assertId, assertPermission, lockGuild, prisma } from "@huginn/backend-shared/database";
import { canEditRole, ALL, computePermissions, hasPermission, type APIGetGuildRoleResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { loadGuildContext, permissionGuard } from "#utils/permissions";

const schema = t.Optional(
   t.Object({
      name: t.Optional(t.String({ minLength: 1 })),
      permissions: t.Optional(t.String()),
      color: t.Optional(t.Nullable(t.String())),
      hoist: t.Optional(t.Boolean()),
      icon: t.Optional(t.Nullable(t.String())),
      mentionable: t.Optional(t.Boolean()),
   }),
);

export const patchGuildRole = new Elysia().use(permissionGuard()).patch(
   "/api/guilds/:guildId/roles/:roleId",
   async ({ guildId, params: { roleId }, body, userId, status }) => {
      const { name: roleName, permissions: requestedPermissions, color, hoist, icon, mentionable } = body ?? {};
      const name = roleName?.trim();

      let rolePermissions: bigint | undefined;
      if (requestedPermissions !== undefined) {
         assertPermission("patchGuildRole", requestedPermissions);
         rolePermissions = BigInt(requestedPermissions);
         if (!hasPermission(ALL, rolePermissions)) return invalidBody(status);
      }

      assertId("patchGuildRole", guildId, roleId);

      const dbGuildId = BigInt(guildId);
      if (color !== undefined && BigInt(roleId) === dbGuildId) return missingPermission(status);

      const update = () =>
         prisma.$transaction(async (tx) => {
            if (!(await lockGuild(tx, dbGuildId))) return missingAccess(status);

            const ctx = await loadGuildContext(userId, guildId, tx);
            if (!ctx) return missingAccess(status);

            const actor = { permissions: computePermissions(ctx), isOwner: ctx.ownerId === userId, topPosition: ctx.topPosition };
            const role = await tx.guildRole.getById(guildId, roleId);
            if (!canEditRole(actor, { permissions: BigInt(role.permissions), position: role.position }, rolePermissions)) return missingPermission(status);

            return tx.guildRole.editRole(guildId, roleId, { name, permissions: rolePermissions, color, hoist, icon, mentionable });
         });
      const result = rolePermissions === undefined ? await update() : await gateway.updateGuildVisibility(guildId, update);
      if (!("id" in result)) return result;

      const topic = dbGuildId.toString();
      dispatchToTopic(topic, "guild_role_update", { guildId: topic, role: result });

      if (hoist !== undefined && rolePermissions === undefined) gateway.channelMemberListManager.refreshGuild(topic);

      const json: APIGetGuildRoleResult = result;
      return status("OK", json);
   },
   { body: schema, guildPermission: { required: ["MANAGE_ROLES"], inaccessible: "missingAccess" } },
);
