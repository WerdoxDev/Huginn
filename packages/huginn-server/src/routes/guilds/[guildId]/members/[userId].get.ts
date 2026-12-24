import type { APIGetGuildMemberResult } from "@huginnjs/shared";

import { prisma, selectGuildMember } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { filterGuildMember } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getGuildMember = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId/members/:userId",
   async ({ guildId, params: { userId }, status }) => {
      const member = await prisma.guildMember.getById(guildId, userId, { select: selectGuildMember });

      const json: APIGetGuildMemberResult = filterGuildMember(member);
      return status("OK", json);
   },
   { guildPermission: { required: [], inaccessible: "missingAccess" } },
);
