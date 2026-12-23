import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { permissionGuard } from "#utils/permissions";

export const deleteGuild = new Elysia().use(permissionGuard()).delete(
   "/api/guilds/:guildId",
   async ({ guildId, status }) => {
      await gateway.updateGuildVisibility(guildId, async () => {
         const guild = await prisma.guild.deleteGuild(guildId);
         gateway.removeGroupPresences(guild.id);
         dispatchToTopic(guild.id, "guild_delete", { id: guild.id });
      });
      return status("No Content");
   },
   { guildPermission: { required: [], inaccessible: "notFound", owner: "required" } },
);
