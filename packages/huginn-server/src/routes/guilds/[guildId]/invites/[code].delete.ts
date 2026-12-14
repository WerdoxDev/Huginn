import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { InviteType } from "@huginnjs/shared";
import Elysia from "elysia";

export const deleteGuildInvite = new Elysia().use(verifyJwt()).delete("/api/guilds/:guildId/invites/:code", async ({ params, tokenPayload, status }) => {
   const deleted = await prisma.invite.deleteMany({
      where: { code: params.code, type: InviteType.GUILD, guildId: BigInt(params.guildId), guild: { ownerId: BigInt(tokenPayload.id) } },
   });
   if (!deleted.count) return missingAccess(status);

   return status("No Content");
});
