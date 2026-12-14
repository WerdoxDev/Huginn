import { tryCatch } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectMessagePin } from "@huginn/backend-shared/database/common";
import { MessageFlags, MessageType, type APIPutChannelPinResult } from "@huginnjs/shared";
import Elysia from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { dispatchMessage, filterMessage } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const putChannelMessagePin = new Elysia().use(permissionGuard()).put(
   "/api/channels/:channelId/messages/pins/:messageId",
   async ({ channelId, guildId, params: { messageId }, userId, status }) => {
      await prisma.message.getById(channelId, messageId, { select: { id: true } });

      const [, existingPin] = await tryCatch(() =>
         prisma.messagePin.getByMessageId(messageId, {
            select: selectMessagePin,
         }),
      );

      if (existingPin) {
         const result: APIPutChannelPinResult = {
            pinnedAt: existingPin.pinnedAt,
            message: await filterMessage(existingPin.message, { receiverId: userId }),
         };

         return status("Created", result);
      }

      const createdPin = await prisma.messagePin.createPin(
         {
            channelId,
            messageId,
            pinnedById: userId,
         },
         { select: selectMessagePin },
      );

      const result: APIPutChannelPinResult = {
         pinnedAt: createdPin.pinnedAt,
         message: await filterMessage(createdPin.message, { receiverId: userId }),
      };

      dispatchToTopic(channelId, "message_update", { ...result.message, guildId });
      await dispatchMessage({
         authorId: userId,
         channelId,
         guildId,
         type: MessageType.CHANNEL_PINNED_MESSAGE,
         messageReferenceId: messageId,
         flags: MessageFlags.NONE,
      });

      return status("Created", result);
   },
   { channelPermission: { required: [], inaccessible: "missingAccess", messageChannel: true } },
);
