import { notFound } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { permissionGuard } from "#utils/permissions";

export const getGuildRole = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId/roles/:roleId",
   async ({ guildId, params: { roleId }, status }) => {
      const role = await prisma.guildRole.getRole(guildId, roleId);
      if (!role) return notFound(status);

      return status("OK", role);
   },
   { guildPermission: { required: [], inaccessible: "missingAccess" } },
);
