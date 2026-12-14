import { invalidBody, missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { ChannelType } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuildChannel } from "#utils/helpers";

const schema = t.Object({
   type: t.Union([t.Literal(ChannelType.GUILD_TEXT), t.Literal(ChannelType.GUILD_CATEGORY)]),
   name: t.String({ minLength: 1 }),
   parentId: t.Optional(t.Nullable(t.String())),
});

export const postGuildChannel = new Elysia().use(verifyJwt()).post(
   "/api/guilds/:guildId/channels",
   async ({ params, body, tokenPayload, status }) => {
      const trimmedName = body.name.trim();
      if (!trimmedName) return invalidBody(status);

      const channel = await prisma.guild.createChannel(params.guildId, tokenPayload.id, body.type, trimmedName, body.parentId);
      if (channel === undefined) return missingAccess(status);
      if (channel === null) return invalidBody(status);

      const guildChannel = filterGuildChannel(channel);
      for (const session of gateway.sessions.values()) {
         if (session.isSubscribed(guildChannel.guildId)) session.subscribe(guildChannel.id);
      }
      dispatchToTopic(guildChannel.guildId, "channel_create", guildChannel);
      return status("No Content");
   },
   { body: schema },
);
