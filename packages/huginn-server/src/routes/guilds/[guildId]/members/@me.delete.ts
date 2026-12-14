import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";

export const deleteGuildMembership = new Elysia().use(verifyJwt()).delete("/api/guilds/:guildId/members/@me", async ({ params, tokenPayload, status }) => {
   const guild = await prisma.guild.leaveGuild(params.guildId, tokenPayload.id);
   if (!guild) return missingAccess(status);

   for (const channel of guild.channels) {
      gateway.unsubscribeSessionsFromTopic(tokenPayload.id, channel.id);
   }
   gateway.unsubscribeSessionsFromTopic(tokenPayload.id, guild.id);

   dispatchToTopic(tokenPayload.id, "guild_delete", { id: guild.id });
   return status("No Content");
});
