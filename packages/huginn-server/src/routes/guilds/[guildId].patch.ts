import { invalidBody, missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia, { t } from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";

const schema = t.Object({ name: t.String({ minLength: 1 }) });

export const patchGuild = new Elysia().use(verifyJwt()).patch(
   "/api/guilds/:guildId",
   async ({ params, body, tokenPayload, status }) => {
      const trimmedName = body.name.trim();
      if (!trimmedName) return invalidBody(status);

      const guild = await prisma.guild.editGuild(params.guildId, tokenPayload.id, trimmedName);
      if (!guild) return missingAccess(status);

      dispatchToTopic(guild.id, "guild_update", guild);
      return status("No Content");
   },
   { body: schema },
);
