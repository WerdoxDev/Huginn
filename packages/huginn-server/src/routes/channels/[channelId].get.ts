import { prisma } from "@huginn/backend-shared/database";
import { omitChannelRecipient, selectChannelDefaults, selectGuildChannel } from "@huginn/backend-shared/database/common";
import { type APIGetChannelByIdResult, merge } from "@huginnjs/shared";
import Elysia from "elysia";

import { filterChannel, filterGuildChannel } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getChannel = new Elysia().use(permissionGuard()).get(
   "/api/channels/:channelId",
   async ({ status, params: { channelId }, tokenPayload }) => {
      const channel = await prisma.channel.getById(channelId, {
         select: { ...merge(selectChannelDefaults, omitChannelRecipient(tokenPayload.id)), ...selectGuildChannel },
      });

      const json: APIGetChannelByIdResult = channel.guildId === null ? filterChannel(channel) : filterGuildChannel(channel);
      return status("OK", json);
   },
   { channelPermission: { required: [], inaccessible: "notFound" } },
);
