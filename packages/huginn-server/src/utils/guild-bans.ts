import type { Context } from "elysia";

import { missingAccess, missingPermission, singleError } from "@huginn/backend-shared";
import { assertId, lockGuild, prisma } from "@huginn/backend-shared/database";
import { computePermissions, Errors, hasPermission, idFix, P, type GuildContext, type Snowflake } from "@huginnjs/shared";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuildBan } from "#utils/helpers";
import { loadGuildContext } from "#utils/permissions";
import { canEditGuildMember } from "#utils/permissions-hierarchy";

async function getBanRecipients(tx: Pick<typeof prisma, "guildMember">, { guildId, ownerId, everyone }: GuildContext) {
   // A session can be authenticated while its guild subscriptions are refreshing.
   const connectedUsers = new Set<bigint>();
   for (const session of gateway.sessions.values()) {
      if (session.user) connectedUsers.add(BigInt(session.user.id));
   }
   if (!connectedUsers.size) return [];

   const members = await tx.guildMember.findMany({
      where: { guildId: BigInt(guildId), userId: { in: [...connectedUsers] } },
      select: {
         userId: true,
         timedOutUntil: true,
         roles: { select: { role: { select: { id: true, permissions: true } } } },
      },
   });

   const recipients: Snowflake[] = [];
   for (const member of members) {
      const userId = member.userId.toString();
      const roles = member.roles.map(({ role }) => ({ id: role.id.toString(), permissions: role.permissions }));
      const permissions = computePermissions({ guildId, ownerId, everyone, userId, roles, timedOutUntil: member.timedOutUntil, permissionOverwrites: [] });
      if (hasPermission(permissions, P.BAN_MEMBERS)) recipients.push(userId);
   }
   return recipients;
}

export async function updateGuildBan(
   actorId: Snowflake,
   guildId: Snowflake,
   userId: Snowflake,
   change: { kind: "ban"; reason: string | null } | { kind: "unban" },
   status: Context["status"],
) {
   assertId("updateGuildBan", guildId, userId);

   const key = { guildId: BigInt(guildId), userId: BigInt(userId) };
   const topic = key.guildId.toString();
   const targetId = key.userId.toString();

   const update = async () => {
      const result = await prisma.$transaction(async (tx) => {
         await lockGuild(tx, key.guildId);

         const ctx = await loadGuildContext(actorId, topic, tx);
         if (!ctx) return missingAccess(status);

         const permissions = computePermissions(ctx);
         if (!hasPermission(permissions, P.BAN_MEMBERS)) return missingPermission(status);

         if (change.kind === "unban") {
            const deleted = await tx.guildBan.deleteMany({ where: key });
            if (!deleted.count) return singleError(Errors.unknownBan(targetId), status, "Not Found");

            return { recipients: await getBanRecipients(tx, ctx), ban: null };
         }

         if (targetId === actorId || targetId === ctx.ownerId) return missingPermission(status);
         if (await tx.guildBan.exists(key)) return status("No Content");

         const member = await loadGuildContext(targetId, topic, tx);
         if (member) {
            const actor = { permissions, isOwner: actorId === ctx.ownerId, topPosition: ctx.topPosition };
            const target = { isOwner: false, isSelf: false, topPosition: member.topPosition };
            if (!canEditGuildMember(actor, target)) return missingPermission(status);

            await tx.guildMember.removeMember(topic, targetId);
         } else if (!(await tx.user.exists({ id: key.userId }))) {
            return singleError(Errors.unknownUser(targetId), status, "Not Found");
         }

         const ban = await tx.guildBan.create({ data: { ...key, bannedBy: BigInt(actorId), reason: change.reason } });
         return { recipients: await getBanRecipients(tx, ctx), ban, removedMember: !!member };
      });
      if (!("recipients" in result)) return result;

      const target = { guildId: topic, userId: targetId };
      if (result.ban) {
         if (result.removedMember) {
            gateway.removeGroupPresences(topic, targetId);
            dispatchToTopic(topic, "guild_members_remove", target, targetId);
            dispatchToTopic(targetId, "guild_delete", { id: topic });
         }
         dispatchToTopic(result.recipients, "guild_ban_add", filterGuildBan(idFix(result.ban)));
      } else {
         dispatchToTopic(result.recipients, "guild_ban_remove", target);
      }

      return status("No Content");
   };

   return change.kind === "ban" ? gateway.updateGuildVisibility(topic, update) : update();
}
