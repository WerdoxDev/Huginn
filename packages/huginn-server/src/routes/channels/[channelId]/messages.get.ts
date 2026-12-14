import { prisma } from "@huginn/backend-shared/database";
import { selectAllMessage } from "@huginn/backend-shared/database/common";
import { type APIGetChannelMessagesResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { filterMessage } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getChannelMessages = new Elysia().use(permissionGuard()).get(
   "/api/channels/:channelId/messages",
   async ({ query: { after, before, limit, around }, channelId, userId, status }) => {
      const dbMessages = await prisma.message.getMessages(channelId, limit ?? 50, before, after, around, {
         select: selectAllMessage,
      });

      const messages: APIGetChannelMessagesResult = await Promise.all(dbMessages.map((x) => filterMessage(x, { receiverId: userId })));

      return status("OK", messages);
   },
   {
      channelPermission: { required: ["READ_MESSAGE_HISTORY"], inaccessible: "missingAccess", messageChannel: true },
      query: t.Object({
         limit: t.Optional(t.Number()),
         before: t.Optional(t.String()),
         after: t.Optional(t.String()),
         around: t.Optional(t.String()),
      }),
   },
);
