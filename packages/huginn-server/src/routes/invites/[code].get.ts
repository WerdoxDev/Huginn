import { missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectInviteDefaults } from "@huginn/backend-shared/database/common";
import { ChannelType, idFix, InviteType, type APIGetInviteResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";

import { gateway } from "#server";
import { filterInvite } from "#utils/helpers";

export const getInvite = new Elysia().use(verifyJwt()).get(
   "/api/invites/:code",
   async ({ tokenPayload, params, status }) => {
      const invite = await prisma.invite.findUnique({
         where: {
            code: params.code,
            type: InviteType.GUILD,
            expiresAt: { gt: new Date() },
            guild: { bans: { none: { userId: BigInt(tokenPayload.id) } } },
         },
         select: {
            ...selectInviteDefaults,
            guild: { select: { ...selectInviteDefaults.guild.select, _count: { select: { members: true } } } },
         },
      });
      if (!invite || invite.channel.type !== ChannelType.GUILD_TEXT || !invite.channel.name) return missingAccess(status);

      const { _count, ...guild } = invite.guild;
      const json: APIGetInviteResult = {
         ...filterInvite(idFix({ ...invite, guild })),
         memberCount: _count.members,
         onlineCount: gateway.presenceManager.getOnlineGuildMemberCount(guild.id.toString()),
      };
      return status("OK", json);
   },
   { params: t.Object({ code: t.String() }) },
);
