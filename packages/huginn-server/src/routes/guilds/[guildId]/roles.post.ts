import { invalidBody, missingAccess, missingPermission } from "@huginn/backend-shared";
import { assertId, assertPermission, lockGuild, prisma } from "@huginn/backend-shared/database";
import { ALL, computePermissions, CONSTANTS, hasPermission, P, type APIPatchGuildRoleResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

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

export const postGuildRole = new Elysia().use(permissionGuard()).post(
   "/api/guilds/:guildId/roles",
   async ({ guildId, body, userId, status }) => {
      const {
         name: roleName = "new role",
         permissions: requestedPermissions = "0",
         color = null,
         hoist = false,
         icon = null,
         mentionable = false,
      } = body ?? {};
      const name = roleName.trim();

      assertPermission("postGuildRole", requestedPermissions);
      const rolePermissions = requestedPermissions === undefined ? CONSTANTS.DEFAULT_EVERYONE_PERMISSIONS : BigInt(requestedPermissions);

      if (!name || !hasPermission(ALL, rolePermissions)) return invalidBody(status);
      assertId("postGuildRole", guildId);

      const dbGuildId = BigInt(guildId);
      const result = await prisma.$transaction(async (tx) => {
         if (!(await lockGuild(tx, dbGuildId))) return missingAccess(status);

         const ctx = await loadGuildContext(userId, guildId, tx);
         if (!ctx) return missingAccess(status);
         if (!hasPermission(computePermissions(ctx), P.MANAGE_ROLES | rolePermissions)) return missingPermission(status);

         return tx.guildRole.createRole(guildId, { name, permissions: rolePermissions, color, hoist, icon, mentionable });
      });
      if (!("role" in result)) return result;

      const topic = dbGuildId.toString();
      dispatchToTopic(topic, "guild_role_create", { guildId: topic, role: result.role });
      for (const role of result.shiftedRoles) {
         dispatchToTopic(topic, "guild_role_update", { guildId: topic, role });
      }

      const json: APIPatchGuildRoleResult = result.role;
      return status("Created", json);
   },
   { body: schema, guildPermission: { required: ["MANAGE_ROLES"], inaccessible: "missingAccess" } },
);
