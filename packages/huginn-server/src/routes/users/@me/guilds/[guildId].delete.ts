import { missingAccess } from "@huginn/backend-shared";
import { lockGuild, prisma } from "@huginn/backend-shared/database";
import Elysia from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { permissionGuard } from "#utils/permissions";

export const deleteGuildMembership = new Elysia().use(permissionGuard()).delete(
   "/api/users/@me/guilds/:guildId",
   async ({ guildId, userId, status }) => {
      const topic = BigInt(guildId).toString();
      const leave = () =>
         prisma.$transaction(async (tx) => {
            await lockGuild(tx, BigInt(guildId));
            return tx.guildMember.removeMember(topic, userId);
         });

      const removed = await gateway.updateGuildVisibility(topic, leave);
      if (!removed) return missingAccess(status);

      dispatchToTopic(userId, "guild_delete", { id: topic });
      return status("No Content");
   },
   { guildPermission: { required: [], inaccessible: "forbidden", owner: "excluded" } },
);
