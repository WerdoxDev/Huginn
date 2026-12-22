import { missingAccess } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { type APIGetChannelPermissionsResult, computeChannelPermissions } from "@huginnjs/shared";
import Elysia from "elysia";

import { permissionGuard } from "#utils/permissions";

export const getChannelRolePermissions = new Elysia().use(permissionGuard()).get(
   "/api/channels/:channelId/permissions/role/:roleId",
   async ({ guildChannelContext: ctx, params: { roleId }, status }) => {
      if (!ctx) return missingAccess(status);

      const { guildId, everyone, permissionOverwrites } = ctx;
      const role = await prisma.guildRole.getById(guildId, roleId, { select: { id: true, permissions: true } });

      const roles = role.id === guildId ? [] : [{ id: role.id, permissions: BigInt(role.permissions) }];
      const permissions = computeChannelPermissions({ kind: "guild", guildId, everyone, roles, permissionOverwrites });
      const result: APIGetChannelPermissionsResult = { permissions: permissions.toString() };
      return status("OK", result);
   },
   { channelPermission: { required: [], inaccessible: "notFound" } },
);
