import { invalidBody, missingAccess } from "@huginn/backend-shared";
import { ALL, hasPermission } from "@huginnjs/shared";
import Elysia from "elysia";

import { channelPermissionSchema, updateChannelPermission } from "#utils/channel-permissions";
import { permissionGuard } from "#utils/permissions";

export const putChannelPermission = new Elysia().use(permissionGuard()).put(
   "/api/channels/:channelId/permissions/:overwriteId",
   async ({ channelId, guildId, params: { overwriteId }, userId, body, status }) => {
      if (!guildId) return missingAccess(status);

      const allow = BigInt(body.allow);
      const deny = BigInt(body.deny);
      if (!hasPermission(ALL, allow | deny) || (allow & deny) !== 0n) return invalidBody(status);

      return updateChannelPermission(userId, guildId, channelId, overwriteId, { type: body.type, allow, deny }, status);
   },
   { body: channelPermissionSchema, channelPermission: { required: ["MANAGE_ROLES"], inaccessible: "notFound" } },
);
