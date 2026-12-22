import { missingAccess } from "@huginn/backend-shared";
import { idFix, type APIGetGuildChannelsResult } from "@huginnjs/shared";
import Elysia from "elysia";

import { filterGuildChannel } from "#utils/helpers";
import { getVisibleChannels, permissionGuard } from "#utils/permissions";

export const getGuildChannels = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId/channels",
   async ({ guildId, userId, status }) => {
      const channels = await getVisibleChannels(userId, guildId);
      if (channels === null) return missingAccess(status);

      const json: APIGetGuildChannelsResult = idFix(channels).map(filterGuildChannel);
      return status("OK", json);
   },
   { guildPermission: { required: [], inaccessible: "missingAccess" } },
);
