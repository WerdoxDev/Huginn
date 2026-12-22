import Elysia, { t } from "elysia";

import { updateGuildBan } from "#utils/guild-bans";
import { permissionGuard } from "#utils/permissions";

export const putGuildBan = new Elysia()
   .use(permissionGuard())
   .put(
      "/api/guilds/:guildId/bans/:userId",
      ({ guildId, userId, params, body, status }) => updateGuildBan(userId, guildId, params.userId, { kind: "ban", reason: body?.reason ?? null }, status),
      {
         guildPermission: { required: ["BAN_MEMBERS"], inaccessible: "missingAccess" },
         body: t.Optional(t.Object({ reason: t.Optional(t.Nullable(t.String())) })),
      },
   );
