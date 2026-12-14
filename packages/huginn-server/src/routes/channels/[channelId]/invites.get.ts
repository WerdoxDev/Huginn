import type { APIGetChannelInvitesResult } from "@huginnjs/shared";

import { missingAccess } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { filterInvite } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getChannelInvites = new Elysia().use(permissionGuard()).get(
   "/api/channels/:channelId/invites",
   async ({ channelId, guildId, status }) => {
      if (guildId === undefined) return missingAccess(status);

      const channelInvites = await prisma.channel.getChannelInvites(channelId, guildId);
      if (!channelInvites) return missingAccess(status);

      const invites: APIGetChannelInvitesResult = channelInvites.map(filterInvite);
      return status("OK", invites);
   },
   { channelPermission: { required: ["MANAGE_CHANNELS"], inaccessible: "missingAccess" } },
);
