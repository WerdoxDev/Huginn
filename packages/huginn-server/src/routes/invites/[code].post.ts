import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectGuildSnapshot, selectInviteDefaults } from "@huginn/backend-shared/database/common";
import { ChannelType, idFix, InviteType, type APIPostInviteResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { gateway } from "#server";
import { dispatchToTopic } from "#utils/gateway-utils";
import { filterGuildChannel, filterInvite } from "#utils/helpers";
import { getVisibleChannels } from "#utils/permissions";

export const postInvite = new Elysia().use(verifyJwt()).post(
   "/api/invites/:code",
   async ({ tokenPayload, params, status }) => {
      const { id: userId } = tokenPayload;
      const { code } = params;

      const result = await prisma.$transaction(async (tx) => {
         // Lock the guild before checking bans and keep the invite valid until the join commits.
         const [active] = await tx.$queryRaw<{ guildId: bigint }[]>`
            SELECT "guildId" FROM "Guild" JOIN "Invite" ON "Guild".id = "Invite"."guildId"
            WHERE code = ${code} AND type = ${InviteType.GUILD} AND "expiresAt" > CURRENT_TIMESTAMP
            FOR UPDATE OF "Guild" FOR SHARE OF "Invite"
         `;
         if (!active) return;

         const ban = await tx.guildBan.findUnique({
            where: { guildId_userId: { guildId: active.guildId, userId: BigInt(userId) } },
            select: { userId: true },
         });
         if (ban) return;

         const invite = await tx.invite.findUniqueOrThrow({ where: { code }, select: selectInviteDefaults });
         if (invite.channel.type !== ChannelType.GUILD_TEXT || !invite.channel.name) return;

         const member = await tx.guildMember.createMember(active.guildId.toString(), userId);

         return { invite: idFix(invite), member };
      });
      if (!result) return missingAccess(status);

      const { invite, member } = result;
      if (member) {
         const guildId = invite.guild.id;
         const [guild, channels] = await Promise.all([prisma.guild.getById(guildId, { select: selectGuildSnapshot }), getVisibleChannels(userId, guildId)]);

         if (guild && channels) {
            await gateway.refreshUserGuildSubscriptions(userId, guildId);
            const members = await prisma.guildMember.findMany({ where: { guildId: BigInt(guildId) }, select: { userId: true } });
            gateway.addGroupPresences(guildId, members.map(({ userId }) => userId.toString()), userId);

            const data = gateway.createGuildCreateData(guild, member.joinedAt, idFix(channels).map(filterGuildChannel));
            dispatchToTopic(userId, "guild_create", data);
         }
      }

      const json: APIPostInviteResult = { ...filterInvite(invite), newMember: !!member };
      return status("OK", json);
   },
   { params: t.Object({ code: t.String() }) },
);
