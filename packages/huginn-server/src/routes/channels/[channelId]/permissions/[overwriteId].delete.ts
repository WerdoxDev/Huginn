import { missingAccess } from "@huginn/backend-shared";
import Elysia from "elysia";

import { updateChannelPermission } from "#utils/channel-permissions";
import { permissionGuard } from "#utils/permissions";

export const deleteChannelPermission = new Elysia().use(permissionGuard()).delete(
   "/api/channels/:channelId/permissions/:overwriteId",
   ({ channelId, guildId, params: { overwriteId }, userId, status }) => {
      if (!guildId) return missingAccess(status);

      return updateChannelPermission(userId, guildId, channelId, overwriteId, null, status);
   },
   { channelPermission: { required: ["MANAGE_ROLES"], inaccessible: "notFound" } },
);
