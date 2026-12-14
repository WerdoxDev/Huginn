import { missingAccess, singleError } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database/index";
import { ChannelType, Errors } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { gateway } from "#server";
import { dispatchCallMessage } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

const schema = t.Object({ recipients: t.Nullable(t.Array(t.String())) });

export const postCallRing = new Elysia().use(permissionGuard()).post(
   "/api/channels/:channelId/call/ring",
   async ({ body, channelId, status, userId }) => {
      const channel = await prisma.channel.getById(channelId, {
         select: {
            id: true,
            type: true,
            recipients: { where: { id: { not: BigInt(userId) } }, select: { id: true } },
         },
      });

      if (channel.type !== ChannelType.DM && channel.type !== ChannelType.GROUP_DM) {
         return missingAccess(status);
      }

      if (body.recipients && !body.recipients?.every((x) => channel.recipients.some((y) => y.id === x))) {
         return singleError(Errors.unknownUser(body.recipients), status);
      }

      const callState = gateway.voiceManager.getCallStates([channel.id]);
      if (callState.length > 0) {
         return status("No Content");
      }

      const message = await dispatchCallMessage({ authorId: userId, channelId });

      gateway.voiceManager.addCall(
         channelId,
         message.id,
         userId,
         channel.recipients.map((x) => x.id),
      );

      return status("No Content");
   },
   {
      channelPermission: { required: [], inaccessible: "missingAccess" },
      body: schema,
   },
);
