import { createErrorFactory, createHuginnError, invalidBody, missingAccess, missingPermission } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectChannelDefaults } from "@huginn/backend-shared/database/common";
import { CDNRoutes, Errors, MessageFlags, MessageType, getFileHash, toArrayBuffer } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { channelWithoutRecipient, dispatchChannel, dispatchMessage, filterChannel, filterGuildChannel } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";
import { cdnUpload } from "#utils/server-request";
import { validateChannelName } from "#utils/validation";

const schema = t.Object({
   name: t.Optional(t.Nullable(t.String())),
   icon: t.Optional(t.Nullable(t.String())),
   owner: t.Optional(t.String()),
   parentId: t.Optional(t.Nullable(t.String())),
});

export const patchChannel = new Elysia().use(permissionGuard()).patch(
   "/api/channels/:channelId",
   async ({ channelId, userId, status, body }) => {
      const channel = await prisma.channel.getById(channelId, {
         select: { name: true, icon: true, ownerId: true, guildId: true },
      });

      if (channel.guildId !== null) {
         const name = body.name?.trim();
         if (body.name === null || name === "" || (name === undefined && body.parentId === undefined)) return invalidBody(status);
         if (body.parentId != null || body.owner !== undefined || body.icon !== undefined) return invalidBody(status);

         const guildId = channel.guildId;
         const parentId = body.parentId;
         const edit = () => prisma.guild.editChannel(guildId, channelId, name, parentId);
         const updatedChannel = parentId === undefined ? await edit() : await gateway.updateGuildVisibility(guildId, edit);
         if (!updatedChannel) return missingAccess(status);

         dispatchToTopic(updatedChannel.id, "channel_update", filterGuildChannel(updatedChannel));
         return status("No Content");
      }

      if (body.parentId !== undefined) return invalidBody(status);

      const formError = createErrorFactory(Errors.invalidFormBody());

      validateChannelName(body.name, formError);

      if (formError.hasErrors()) {
         return createHuginnError(formError, status);
      }

      if (body.owner && channel.ownerId !== userId) {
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
