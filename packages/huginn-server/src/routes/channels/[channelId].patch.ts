import { createErrorFactory, createHuginnError, invalidBody, missingPermission } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectChannelDefaults } from "@huginn/backend-shared/database/common";
import { CDNRoutes, ChannelType, Errors, MessageFlags, MessageType, getFileHash, toArrayBuffer } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { channelPermissionSchema } from "#utils/channel-permissions";
import { updateGuildChannels } from "#utils/guild-channels";
import { channelWithoutRecipient, dispatchChannel, dispatchMessage, filterChannel } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";
import { cdnUpload } from "#utils/server-request";
import { validateChannelName } from "#utils/validation";

const schema = t.Object({
   name: t.Optional(t.Nullable(t.String())),
   topic: t.Optional(t.Nullable(t.String())),
   icon: t.Optional(t.Nullable(t.String())),
   owner: t.Optional(t.String()),
   position: t.Optional(t.Integer({ minimum: 0, maximum: 2147483647 })),
   permissionOverwrites: t.Optional(t.Array(t.Object({ id: t.String(), ...channelPermissionSchema.properties }))),
   parentId: t.Optional(t.Nullable(t.String())),
});

export const patchChannel = new Elysia().use(permissionGuard()).patch(
   "/api/channels/:channelId",
   async ({ channelId, guildId, userId, status, body }) => {
      const { position, parentId, permissionOverwrites } = body;
      if (guildId !== undefined) {
         const name = body.name?.trim();
         if (body.name === null || name === "" || body.owner !== undefined || body.icon !== undefined) return invalidBody(status);

         const topic = body.topic === undefined ? undefined : body.topic?.trim() || null;
         return updateGuildChannels(userId, guildId, { id: channelId, name, topic, position, parentId, permissionOverwrites }, status);
      }

      if (body.topic !== undefined || position !== undefined || parentId !== undefined || permissionOverwrites !== undefined) return invalidBody(status);
      if (body.name === undefined && body.icon === undefined && body.owner === undefined) return invalidBody(status);

      const channel = await prisma.channel.getById(channelId, {
         select: { name: true, icon: true, ownerId: true, type: true },
      });
      if (channel.type !== ChannelType.GROUP_DM) return invalidBody(status);

      const formError = createErrorFactory(Errors.invalidFormBody());

      validateChannelName(body.name, formError);

      if (formError.hasErrors()) {
         return createHuginnError(formError, status);
      }

      if (body.owner !== undefined && channel.ownerId !== userId) {
         return missingPermission(status);
      }

      let channelIconHash: string | undefined | null = undefined;
      if (body.icon !== null && body.icon !== undefined) {
         const data = toArrayBuffer(body.icon);
         channelIconHash = getFileHash(data);

         channelIconHash = (
            await cdnUpload<string>(CDNRoutes.uploadChannelIcon(channelId), {
               files: [{ data: data, name: channelIconHash }],
            })
         ).split(".")[0];
      } else if (body.icon === null) {
         channelIconHash = null;
      }

      const updatedChannel = await prisma.channel.editDirect(channelId, body.name, channelIconHash, body.owner, {
         select: selectChannelDefaults,
      });

      for (const recipient of updatedChannel.recipients) {
         dispatchChannel(filterChannel(updatedChannel), "channel_update", recipient.id);
      }

      if (channel.name !== updatedChannel.name) {
         await dispatchMessage({
            authorId: userId,
            channelId,
            type: MessageType.CHANNEL_NAME_CHANGED,
            content: updatedChannel.name ?? "",
            flags: MessageFlags.NONE,
         });
      }

      if (channel.icon !== updatedChannel.icon) {
         await dispatchMessage({
            authorId: userId,
            channelId,
            type: MessageType.CHANNEL_ICON_CHANGED,
            flags: MessageFlags.NONE,
         });
      }

      if (channel.ownerId !== updatedChannel.ownerId) {
         await dispatchMessage({
            authorId: userId,
            channelId,
            type: MessageType.CHANNEL_OWNER_CHANGED,
            mentions: [updatedChannel.ownerId || ""],
            flags: MessageFlags.NONE,
         });
      }

      return status("OK", channelWithoutRecipient(filterChannel(updatedChannel), userId));
   },
   { body: schema, channelPermission: { required: ["MANAGE_CHANNELS"], inaccessible: "notFound", requireForDirectChannels: false } },
);
