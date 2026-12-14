import { prisma } from "@huginn/backend-shared/database";
import { selectMessagePin } from "@huginn/backend-shared/database/common";
import Elysia from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { filterMessage } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const deleteChannelMessagePin = new Elysia().use(permissionGuard()).delete(
   "/api/channels/:channelId/messages/pins/:messageId",
   async ({ channelId, guildId, params: { messageId }, userId, status }) => {
      const deletedPin = await prisma.messagePin.deletePin(channelId, messageId, {
         select: selectMessagePin,
      });

      dispatchToTopic(channelId, "message_update", {
         ...(await filterMessage(deletedPin.message, { receiverId: userId })),
         guildId,
      });

      return status("No Content");
   },
   { channelPermission: { required: [], inaccessible: "missingAccess", messageChannel: true } },
);
