import Elysia from "elysia";

import { updateGuildMember } from "#utils/guild-members";
import { permissionGuard } from "#utils/permissions";

export const putGuildMemberRole = new Elysia().use(permissionGuard()).put(
   "/api/guilds/:guildId/members/:userId/roles/:roleId",
   async ({ guildId, userId, params, status }) => {
      const result = await updateGuildMember(userId, guildId, params.userId, { roles: { kind: "add", id: params.roleId } }, status);
      if (!("member" in result)) return result;

      return status("No Content");
   },
   { guildPermission: { required: ["MANAGE_ROLES"], inaccessible: "missingAccess" } },
);
