import Elysia from "elysia";

import { updateGuildMember } from "#utils/guild-members";
import { permissionGuard } from "#utils/permissions";

export const deleteGuildMemberRole = new Elysia().use(permissionGuard()).delete(
   "/api/guilds/:guildId/members/:userId/roles/:roleId",
   async ({ guildId, userId, params, status }) => {
      const result = await updateGuildMember(userId, guildId, params.userId, { roles: { kind: "remove", id: params.roleId } }, status);
      if (!("member" in result)) return result;

      return status("No Content");
   },
   { guildPermission: { required: ["MANAGE_ROLES"], inaccessible: "missingAccess" } },
);
