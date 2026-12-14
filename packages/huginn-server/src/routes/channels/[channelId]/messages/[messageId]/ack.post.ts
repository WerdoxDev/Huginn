import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { sendAckedMessagePushNotification as sendAckMessagePushNotification } from "#utils/helpers";

export const postAckMessage = new Elysia()
   .use(verifyJwt())
   .post("/api/channels/:channelId/messages/:messageId/ack", async ({ params: { channelId, messageId }, status, tokenPayload }) => {
      if (!(await prisma.user.hasChannel(tokenPayload.id, channelId))) return missingAccess(status);
      await prisma.message.getById(channelId, messageId, { select: { id: true } });

      await prisma.readState.updateLastRead(tokenPayload.id, channelId, messageId);
      dispatchToTopic(tokenPayload.id, "message_ack", { channelId, messageId });

      sendAckMessagePushNotification(tokenPayload.id, channelId, messageId);

      return status("No Content");
   });
