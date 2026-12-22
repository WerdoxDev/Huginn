import { missingAccess, notFound } from "@huginn/backend-shared";
import { type APIGetChannelPermissionsResult, computeChannelPermissions } from "@huginnjs/shared";
import Elysia from "elysia";

import { loadGuildContext, permissionGuard } from "#utils/permissions";

export const getChannelMemberPermissions = new Elysia().use(permissionGuard()).get(
   "/api/channels/:channelId/permissions/member/:userId",
   async ({ guildChannelContext: ctx, params: { userId }, status }) => {
      if (!ctx) return missingAccess(status);

      const member = await loadGuildContext(userId, ctx.guildId);
      if (!member) return notFound(status);

      const permissions = computeChannelPermissions({ kind: "guild", ...member, permissionOverwrites: ctx.permissionOverwrites });
      const result: APIGetChannelPermissionsResult = { permissions: permissions.toString() };
      return status("OK", result);
   },
   { channelPermission: { required: [], inaccessible: "notFound" } },
);
