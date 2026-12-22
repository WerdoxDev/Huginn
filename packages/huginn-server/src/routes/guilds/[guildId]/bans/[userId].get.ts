import { singleError } from "@huginn/backend-shared";
import { assertId, prisma } from "@huginn/backend-shared/database";
import { Errors, idFix, type APIGetGuildBanResult } from "@huginnjs/shared";
import Elysia from "elysia";

import { filterGuildBan } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getGuildBan = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId/bans/:userId",
   async ({ guildId, params, status }) => {
      assertId("getGuildBan", params.userId);

      const ban = await prisma.guildBan.findUnique({
         where: { guildId_userId: { guildId: BigInt(guildId), userId: BigInt(params.userId) } },
      });
      if (!ban) return singleError(Errors.unknownBan(params.userId), status, "Not Found");

      const json: APIGetGuildBanResult = filterGuildBan(idFix(ban));
      return status("OK", json);
   },
   { guildPermission: { required: ["BAN_MEMBERS"], inaccessible: "missingAccess" } },
);
