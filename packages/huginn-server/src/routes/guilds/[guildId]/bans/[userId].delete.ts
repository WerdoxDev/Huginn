import Elysia from "elysia";

import { updateGuildBan } from "#utils/guild-bans";
import { permissionGuard } from "#utils/permissions";

export const deleteGuildBan = new Elysia()
   .use(permissionGuard())
   .delete(
      "/api/guilds/:guildId/bans/:userId",
      ({ guildId, userId, params, status }) => updateGuildBan(userId, guildId, params.userId, { kind: "unban" }, status),
      { guildPermission: { required: ["BAN_MEMBERS"], inaccessible: "missingAccess" } },
   );
