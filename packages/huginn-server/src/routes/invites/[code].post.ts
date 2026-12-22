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
         // Keep the invite from being revoked between validation and joining.
         const [active] = await tx.$queryRaw<{ guildId: bigint }[]>`
            SELECT "guildId" FROM "Invite"
            WHERE code = ${code} AND type = ${InviteType.GUILD} AND "expiresAt" > CURRENT_TIMESTAMP
            FOR SHARE
         `;
         if (!active) return;

         const invite = await tx.invite.findUniqueOrThrow({ where: { code }, select: selectInviteDefaults });
         if (invite.channel.type !== ChannelType.GUILD_TEXT || !invite.channel.name) return;

         const [member] = await tx.guildMember.createManyAndReturn({
            data: [{ guildId: active.guildId, userId: BigInt(userId) }],
            skipDuplicates: true,
            select: { joinedAt: true },
         });

         return { invite: idFix(invite), member };
      });
      if (!result) return missingAccess(status);

      const { invite, member } = result;
      if (member) {
         const guildId = invite.guild.id;
         const [guild, channels] = await Promise.all([prisma.guild.getById(guildId, { select: selectGuildSnapshot }), getVisibleChannels(userId, guildId)]);

         if (guild && channels) {
            const data = gateway.createGuildCreateData(guild, member.joinedAt, idFix(channels).map(filterGuildChannel));
            await gateway.refreshUserGuildSubscriptions(userId, guildId);
            dispatchToTopic(userId, "guild_create", data);
         }
      }

      const json: APIPostInviteResult = { ...filterInvite(invite), newMember: !!member };
      return status("OK", json);
   },
   { params: t.Object({ code: t.String() }) },
);
