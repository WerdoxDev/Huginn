import { prisma } from "@huginn/backend-shared/database";
import { selectGuildDefaults } from "@huginn/backend-shared/database/common";
import Elysia from "elysia";

import { filterGuild } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

export const getGuild = new Elysia().use(permissionGuard()).get(
   "/api/guilds/:guildId",
   async ({ guildId, status }) => {
      const guild = await prisma.guild.getById(guildId, { select: selectGuildDefaults });

      return status("OK", filterGuild(guild));
   },
   { guildPermission: { required: [], inaccessible: "notFound" } },
);
