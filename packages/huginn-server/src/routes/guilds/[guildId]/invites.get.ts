import type { APIGetGuildInvitesResult } from "@huginnjs/shared";

import { missingAccess } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { filterInvite } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getGuildInvites = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId/invites",
   async ({ guildId, status }) => {
      const guildInvites = await prisma.guild.getGuildInvites(guildId);
      if (!guildInvites) return missingAccess(status);

      const invites: APIGetGuildInvitesResult = guildInvites.map(filterInvite);
      return status("OK", invites);
   },
   { guildPermission: { required: ["MANAGE_GUILD"], inaccessible: "missingAccess" } },
);
