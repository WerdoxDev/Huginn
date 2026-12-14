import { prisma } from "@huginn/backend-shared/database";
import { omitChannelRecipient } from "@huginn/backend-shared/database/common";
import { merge } from "@huginnjs/shared";
import { Elysia } from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { permissionGuard } from "#utils/permissions";

export const postTyping = new Elysia().use(permissionGuard()).post(
   "/api/channels/:channelId/typing",
   async ({ channelId, guildId, userId, status }) => {
      const event = { channelId, userId, timestamp: Date.now() };
      if (guildId !== undefined) {
         dispatchToTopic(channelId, "typing_start", { ...event, guildId }, userId);
         return status("No Content");
      }

      const { recipients } = await prisma.channel.getById(channelId, {
         select: merge({ recipients: { select: { id: true } } }, omitChannelRecipient(userId)),
      });
      for (const recipient of recipients) {
         dispatchToTopic(recipient.id, "typing_start", event);
      }

      return status("No Content");
   },
   { channelPermission: { required: ["SEND_MESSAGES"], inaccessible: "missingAccess", messageChannel: true } },
);
