import { invalidBody, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { type APIPostGuildResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuild, filterGuildChannel } from "#utils/helpers";

const schema = t.Object({ name: t.String({ minLength: 1 }) });

export const postGuild = new Elysia().use(verifyJwt()).post(
   "/api/guilds",
   async ({ tokenPayload, body, status }) => {
      const { id: userId } = tokenPayload;
      const trimmedName = body.name.trim();
      if (!trimmedName) return invalidBody(status);

      const dbGuild = await prisma.guild.createGuild(userId, trimmedName);
      const [ownerMembership] = dbGuild.members;

      const channels = dbGuild.channels.map(filterGuildChannel);
      const members = dbGuild.members.map((member) => ({ user: member.user, joinedAt: member.joinedAt.toISOString() }));

      const guild = {
         ...filterGuild(dbGuild),
         channels,
         members,
         presences: gateway.presenceManager.getGuildMemberPresences(members.map(({ user }) => user.id)),
         voiceStates: gateway.voiceManager.getVoiceStates(channels.map(({ id }) => id)),
         joinedAt: ownerMembership.joinedAt.toISOString(),
      };

      // subscribe sessions to this guild
      gateway.subscribeSessionsToTopic(userId, guild.id);
      for (const channel of guild.channels) {
         gateway.subscribeSessionsToTopic(userId, channel.id);
      }

      dispatchToTopic(userId, "guild_create", guild);

      const json: APIPostGuildResult = filterGuild(dbGuild);
      return status("Created", json);
   },
   { body: schema },
);
