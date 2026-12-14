import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { omitChannelRecipient } from "@huginn/backend-shared/database/common";
import { merge } from "@huginnjs/shared";
import { Elysia } from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";

export const postTyping = new Elysia().use(verifyJwt()).post("/api/channels/:channelId/typing", async ({ params: { channelId }, tokenPayload, status }) => {
   const channel = await prisma.channel.getById(channelId, {
      select: { ...merge({ recipients: { select: { id: true } } }, omitChannelRecipient(tokenPayload.id)), guildId: true },
   });
   if (!(await prisma.user.hasChannel(tokenPayload.id, channelId))) return missingAccess(status);

   const event = { channelId, userId: tokenPayload.id, timestamp: Date.now() };
   if (channel.guildId) {
      dispatchToTopic(channelId, "typing_start", { ...event, guildId: channel.guildId }, tokenPayload.id);
      return status("No Content");
   }

   for (const recipient of channel.recipients) {
      dispatchToTopic(recipient.id, "typing_start", event);
   }

   return status("No Content");
});
