import type { APIGetChannelInvitesResult } from "@huginnjs/shared";

import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { filterInvite } from "#utils/helpers";

export const getChannelInvites = new Elysia().use(verifyJwt()).get("/api/channels/:channelId/invites", async ({ params, tokenPayload, status }) => {
   const channelInvites = await prisma.channel.getChannelInvites(params.channelId, tokenPayload.id);
   if (!channelInvites) return missingAccess(status);

   const invites: APIGetChannelInvitesResult = channelInvites.map(filterInvite);
   return status("OK", invites);
});
