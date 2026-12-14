import { invalidBody, missingAccess } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia, { t } from "elysia";

import { dispatchToTopic } from "#utils/gateway-utils";
import { permissionGuard } from "#utils/permissions";

const schema = t.Object({ name: t.String({ minLength: 1 }) });

export const patchGuild = new Elysia().use(permissionGuard()).patch(
   "/api/guilds/:guildId",
   async ({ guildId, body, status }) => {
      const trimmedName = body.name.trim();
      if (!trimmedName) return invalidBody(status);

      const guild = await prisma.guild.editGuild(guildId, trimmedName);
      if (!guild) return missingAccess(status);

      dispatchToTopic(guild.id, "guild_update", guild);
      return status("No Content");
   },
   { body: schema, guildPermission: { required: ["MANAGE_GUILD"], inaccessible: "notFound" } },
);
