import type { APIGetGuildRolesResult } from "@huginnjs/shared";

import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { permissionGuard } from "#utils/permissions";

export const getGuildRoles = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId/roles",
   async ({ guildId, status }) => {
      const roles = await prisma.guildRole.getRoles(guildId);

      const json: APIGetGuildRolesResult = roles;
      return status("OK", json);
   },
   { guildPermission: { required: [], inaccessible: "missingAccess" } },
);
