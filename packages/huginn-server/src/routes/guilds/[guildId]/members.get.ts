import { assertId, prisma, selectGuildMember } from "@huginn/backend-shared/database";
import { idFix, type APIGetGuildMembersResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { filterGuildMember } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getGuildMembers = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId/members",
   async ({ guildId, query: { limit = 50, after }, status }) => {
      if (after !== undefined) assertId("getGuildMembers", after);

      const members = await prisma.guildMember.findMany({
         where: { guildId: BigInt(guildId), userId: after === undefined ? undefined : { gt: BigInt(after) } },
         orderBy: { userId: "asc" },
         take: limit,
         select: selectGuildMember,
      });

      const json: APIGetGuildMembersResult = idFix(members).map(filterGuildMember);
      return status("OK", json);
   },
   {
      guildPermission: { required: ["VIEW_CHANNEL"], inaccessible: "missingAccess" },
      query: t.Object({
         limit: t.Optional(t.Integer({ minimum: 1, maximum: 1000 })),
         after: t.Optional(t.String()),
      }),
   },
);
