import { missingPermission } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database/index";
import Elysia from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { permissionGuard } from "#utils/permissions";

export const deleteMessage = new Elysia().use(permissionGuard()).delete(
   "/api/channels/:channelId/messages/:messageId",
   async ({ channelId, guildId, params: { messageId }, userId, status }) => {
      const messageToCheck = await prisma.message.getById(channelId, messageId, {
         select: { author: { select: { id: true } } },
      });
      if (messageToCheck.author.id !== userId) {
         return missingPermission(status);
      }

      const deletedMessage = await prisma.message.deleteById(messageId, channelId, {
         select: { id: true, channelId: true },
      });
      dispatchToTopic(channelId, "message_delete", {
         id: deletedMessage.id,
         channelId: deletedMessage.channelId,
         guildId,
      });

      return status("No Content");
   },
   { channelPermission: { required: [], inaccessible: "missingAccess", messageChannel: true } },
);
