import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";

export const deleteGuild = new Elysia().use(verifyJwt()).delete("/api/guilds/:guildId", async ({ params, tokenPayload, status }) => {
   const guild = await prisma.guild.deleteGuild(params.guildId, tokenPayload.id);
   if (!guild) return missingAccess(status);

   try {
      dispatchToTopic(guild.id, "guild_delete", { id: guild.id });
   } finally {
      for (const session of gateway.sessions.values()) {
         if (session.isSubscribed(guild.id)) session.unsubscribe(guild.id);
         for (const channel of guild.channels) {
            if (session.isSubscribed(channel.id)) session.unsubscribe(channel.id);
         }
      }
   }
   return status("No Content");
});
