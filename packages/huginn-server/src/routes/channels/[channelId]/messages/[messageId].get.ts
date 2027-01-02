import { prisma } from "@huginn/backend-shared/database";
import { selectAllMessage } from "@huginn/backend-shared/database/common";
import { type APIGetMessageByIdResult } from "@huginnjs/shared";
import Elysia from "elysia";

import { filterMessage } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getMessage = new Elysia().use(permissionGuard()).get(
   "/api/channels/:channelId/messages/:messageId",
   async ({ channelId, userId, params: { messageId }, status }) => {
      const dbMessage = await prisma.message.getById(channelId, messageId, {
         select: selectAllMessage,
      });
      const message: APIGetMessageByIdResult = await filterMessage(dbMessage, { receiverId: userId });

      return status("OK", message);
   },
   { channelPermission: { required: ["READ_MESSAGE_HISTORY"], inaccessible: "missingAccess", messageChannel: true } },
);
