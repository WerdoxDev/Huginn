import { prisma } from "@huginn/backend-shared/database";
import { selectMessagePin } from "@huginn/backend-shared/database/common";
import { type APIGetChannelPinsResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { filterMessage } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

const querySchema = t.Object({
   limit: t.Optional(t.Number()),
   before: t.Optional(t.String()),
});

export const getChannelMessagePins = new Elysia().use(permissionGuard()).get(
   "/api/channels/:channelId/messages/pins",
   async ({ channelId, query: { before, limit }, userId, status }) => {
      const dbPins = await prisma.messagePin.getChannelPins(channelId, limit ?? 50, before, {
         orderBy: { messageId: "desc" },
         select: selectMessagePin,
      });

      const json: APIGetChannelPinsResult = await Promise.all(
         dbPins.map(async (pin) => ({
            pinnedAt: pin.pinnedAt,
            message: await filterMessage(pin.message, { receiverId: userId }),
         })),
      );

      return status("OK", json);
   },
   {
      channelPermission: { required: ["READ_MESSAGE_HISTORY"], inaccessible: "missingAccess", messageChannel: true },
      query: querySchema,
   },
);
