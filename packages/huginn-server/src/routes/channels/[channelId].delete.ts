import { missingAccess } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { omitChannelRecipient, selectChannelDefaults, selectChannelRecipients } from "@huginn/backend-shared/database/common";
import { type APIDeleteDMChannelResult, ChannelType, MessageFlags, MessageType, merge, omit } from "@huginnjs/shared";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { dispatchChannel, dispatchMessage, filterChannel, filterGuildChannel } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const deleteChannel = new Elysia().use(permissionGuard()).delete(
   "/api/channels/:channelId",
   async ({ channelId, userId, status }) => {
      const channel = await prisma.channel.getById(channelId, {
         select: { ...selectChannelRecipients, type: true, ownerId: true, guildId: true },
      });

      if (channel.guildId !== null) {
         const type = channel.type;
         if (type !== ChannelType.GUILD_TEXT && type !== ChannelType.GUILD_CATEGORY) return missingAccess(status);

         const children = await prisma.guild.deleteChannel(channel.guildId, channelId, type);
         if (!children) return missingAccess(status);

         for (const session of gateway.sessions.values()) {
            if (session.isSubscribed(channelId)) session.unsubscribe(channelId);
         }

         for (const child of children) {
            dispatchToTopic(channel.guildId, "channel_update", filterGuildChannel(child));
         }
         dispatchToTopic(channel.guildId, "channel_delete", { id: channelId, guildId: channel.guildId, type });
         return status("No Content");
      }

      if ((channel.type !== ChannelType.DM && channel.type !== ChannelType.GROUP_DM) || !(await prisma.user.hasChannel(userId, channelId))) {
         return missingAccess(status);
      }

      // Delete or leave the DM
      const leftChannel = await prisma.channel.leaveDirect(channelId, userId, {
         select: merge(selectChannelDefaults, omitChannelRecipient(userId)),
      });
      const filteredChannel: APIDeleteDMChannelResult = filterChannel(leftChannel);
      // Delete read state
      await prisma.readState.deleteState(userId, leftChannel.id);

      // Dispatch channel delete event
      dispatchToTopic(userId, "channel_delete", omit(filteredChannel, ["recipients"]));

      // Dispatch channel recipient remove event
      const removedRecipient = channel.recipients.find((x) => x.id === userId);
      if (channel.type === ChannelType.GROUP_DM && removedRecipient) {
         // Don't send recipient remove to the user who initiated this removal
         gateway.unsubscribeSessionsFromTopic(userId, channelId);

         dispatchToTopic(channelId, "channel_recipient_remove", {
            channelId: channelId,
            user: removedRecipient,
         });
      }

      // Send a recipient remove message in group dm
      if (channel.type === ChannelType.GROUP_DM && leftChannel.recipients.length > 0) {
         await dispatchMessage({
            authorId: userId,
            channelId,
            type: MessageType.RECIPIENT_REMOVE,
            flags: MessageFlags.NONE,
         });
      }

      // If the channel is now empty, delete it
      if (leftChannel.recipients.length === 0 && channel.type === ChannelType.GROUP_DM) {
         const deletedChannel = await prisma.channel.deleteGroupDirect(channelId, { select: selectChannelDefaults });
         const filteredChannel = filterChannel(deletedChannel);
         return status("OK", filteredChannel);
      }

      // Transfer the old owner to a new one alphabetically
      if (channel.ownerId === userId) {
         const updatedChannel = await prisma.channel.editDirect(
            channelId,
            undefined,
            undefined,
            channel.recipients.filter((x) => x.id !== userId).toSorted((a, b) => (a.username > b.username ? 1 : -1))[0].id,
            { select: merge(selectChannelDefaults, omitChannelRecipient(userId)) },
         );

         // Send out updated owner id to everyone except our user
         const filteredChannel: APIDeleteDMChannelResult = filterChannel(updatedChannel);
         for (const recipient of updatedChannel.recipients) {
            dispatchChannel(filteredChannel, "channel_update", recipient.id);
         }

         return status("OK", filteredChannel);
      }

      return status("OK", filteredChannel);
   },
   { channelPermission: { required: ["MANAGE_CHANNELS"], inaccessible: "notFound", requireForDirectChannels: false } },
);
