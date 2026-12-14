import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { sendAckedMessagePushNotification as sendAckMessagePushNotification } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const postAckMessage = new Elysia().use(permissionGuard()).post(
   "/api/channels/:channelId/messages/:messageId/ack",
   async ({ channelId, params: { messageId }, status, userId }) => {
      await prisma.message.getById(channelId, messageId, { select: { id: true } });

      await prisma.readState.updateLastRead(userId, channelId, messageId);
      dispatchToTopic(userId, "message_ack", { channelId, messageId });

      sendAckMessagePushNotification(userId, channelId, messageId);

      return status("No Content");
   },
   { channelPermission: { required: ["READ_MESSAGE_HISTORY"], inaccessible: "missingAccess", messageChannel: true } },
);
