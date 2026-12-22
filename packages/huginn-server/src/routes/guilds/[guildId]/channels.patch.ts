import Elysia, { t } from "elysia";

import { updateGuildChannels } from "#utils/guild-channels";
import { permissionGuard } from "#utils/permissions";

const schema = t.Array(
   t.Object({
      id: t.String(),
      position: t.Optional(t.Integer({ minimum: 0, maximum: 2147483647 })),
      lockPermissions: t.Optional(t.Boolean()),
      parentId: t.Optional(t.Nullable(t.String())),
   }),
);

export const patchGuildChannelPosition = new Elysia()
   .use(permissionGuard())
   .patch("/api/guilds/:guildId/channels", ({ params, userId, body, status }) => updateGuildChannels(userId, params.guildId, body, status), {
      body: schema,
      guildPermission: { required: [], inaccessible: "missingAccess" },
   });
