import { missingAccess } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { InviteType } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { permissionGuard } from "#utils/permissions";

export const deleteGuildInvite = new Elysia().use(permissionGuard()).delete(
   "/api/guilds/:guildId/invites/:code",
   async ({ guildId, params, status }) => {
      const deleted = await prisma.invite.deleteMany({
         where: { code: params.code, type: InviteType.GUILD, guildId: BigInt(guildId) },
      });
      if (!deleted.count) return missingAccess(status);

      return status("No Content");
   },
   { params: t.Object({ guildId: t.String(), code: t.String() }), guildPermission: { required: ["MANAGE_GUILD"], inaccessible: "missingAccess" } },
);
