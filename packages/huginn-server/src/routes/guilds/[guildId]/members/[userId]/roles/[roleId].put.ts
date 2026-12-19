import Elysia from "elysia";

import { permissionGuard } from "#utils/permissions";

import { handleGuildMemberUpdate } from "../../handle-guild-member-update";

export const putGuildMemberRole = new Elysia().use(permissionGuard()).put(
   "/api/guilds/:guildId/members/:userId/roles/:roleId",
   async ({ guildId, userId, params, status }) => {
      const result = await handleGuildMemberUpdate(userId, guildId, params.userId, { roles: { kind: "add", id: params.roleId } }, status);
      if (!("member" in result)) return result;

      return status("No Content");
   },
   { guildPermission: { required: ["MANAGE_ROLES"], inaccessible: "missingAccess" } },
);
