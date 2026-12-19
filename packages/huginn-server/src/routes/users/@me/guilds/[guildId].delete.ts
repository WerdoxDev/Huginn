import { missingAccess } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { permissionGuard } from "#utils/permissions";

export const deleteGuildMembership = new Elysia().use(permissionGuard()).delete(
   "/api/users/@me/guilds/:guildId",
   async ({ guildId, userId, status }) => {
      const deletee = () => prisma.guild.leaveGuild(guildId, userId);
      const guild = await gateway.updateGuildVisibility(guildId, deletee);
      if (!guild) return missingAccess(status);

      dispatchToTopic(userId, "guild_delete", { id: guild.id });
      return status("No Content");
   },
   { guildPermission: { required: [], inaccessible: "forbidden", owner: "excluded" } },
);
