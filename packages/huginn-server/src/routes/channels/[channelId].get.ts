import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { omitChannelRecipient, selectChannelDefaults } from "@huginn/backend-shared/database/common";
import { type APIGetChannelByIdResult, ChannelType, merge } from "@huginnjs/shared";
import Elysia from "elysia";

import { filterChannel } from "#utils/helpers";

export const getChannel = new Elysia().use(verifyJwt()).get("/api/channels/:channelId", async ({ status, params: { channelId }, tokenPayload }) => {
   const channel = await prisma.channel.getById(channelId, {
      select: { ...merge(selectChannelDefaults, omitChannelRecipient(tokenPayload.id)), guildId: true, parentId: true },
   });

   if (!(await prisma.user.hasChannel(tokenPayload.id, channelId))) {
      return missingAccess(status);
   }

   const json: APIGetChannelByIdResult =
      channel.type === ChannelType.GUILD_TEXT && channel.guildId
         ? {
              id: channel.id,
              type: ChannelType.GUILD_TEXT,
              name: channel.name!,
              guildId: channel.guildId,
              parentId: channel.parentId,
              lastMessageId: channel.lastMessageId,
           }
         : filterChannel(channel);
   return status("OK", json);
});
