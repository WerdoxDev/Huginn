import { assertId, prisma } from "@huginn/backend-shared/database";
import { idFix, type APIGetGuildBansResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { filterGuildBan } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getGuildBans = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId/bans",
   async ({ guildId, query: { limit = 50, before, after }, status }) => {
      if (before !== undefined) assertId("getGuildBans", before);
      if (after !== undefined) assertId("getGuildBans", after);

      const bans = await prisma.guildBan.findMany({
         where: {
            guildId: BigInt(guildId),
            userId: {
               lt: before === undefined ? undefined : BigInt(before),
               gt: after === undefined ? undefined : BigInt(after),
            },
         },
         orderBy: { userId: "asc" },
         // Take the nearest preceding page while keeping results in ascending order.
         take: before !== undefined && after === undefined ? -limit : limit,
      });

      const json: APIGetGuildBansResult = idFix(bans).map(filterGuildBan);
      return status("OK", json);
   },
   {
      guildPermission: { required: ["BAN_MEMBERS"], inaccessible: "missingAccess" },
      query: t.Object({
         limit: t.Optional(t.Integer({ minimum: 1, maximum: 1000 })),
         before: t.Optional(t.String()),
         after: t.Optional(t.String()),
      }),
   },
);
