import { invalidBody, missingAccess } from "@huginn/backend-shared";
import { lockGuild, prisma } from "@huginn/backend-shared/database";
import { selectInviteDefaults } from "@huginn/backend-shared/database/common";
import { ChannelType, idFix, InviteType, type APIPostChannelInviteResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";
import { randomBytes } from "node:crypto";

import { filterInvite } from "#utils/helpers";
import { permissionGuard } from "#utils/permissions";

const schema = t.Object({ maxAge: t.Number({ minimum: 0 }) });

export const postChannelInvite = new Elysia().use(permissionGuard()).post(
   "/api/channels/:channelId/invites",
   async ({ channelId, guildId, userId, body, status }) => {
      if (guildId === undefined) return missingAccess(status);

      const dbGuildId = BigInt(guildId);
      const dbChannelId = BigInt(channelId);
      const inviterId = BigInt(userId);

      const invite = idFix(
         await prisma.$transaction(async (tx) => {
            await lockGuild(tx, dbGuildId);

            const [channel] = await tx.$queryRaw<{ id: bigint }[]>`
            SELECT id FROM "Channel" WHERE id = ${dbChannelId} AND "guildId" = ${dbGuildId}
               AND type = ${ChannelType.GUILD_TEXT} AND name IS NOT NULL FOR KEY SHARE
         `;
            if (!channel) return null;

            const settings = { guildId: dbGuildId, channelId: dbChannelId, type: InviteType.GUILD, inviterId, maxAge: body.maxAge };
            const existing = await tx.invite.findFirst({
               where: { ...settings, expiresAt: { gt: new Date() } },
               select: selectInviteDefaults,
            });
            if (existing) return existing;

            const code = randomBytes(8).toString("base64url");
            return tx.invite.create({
               data: { ...settings, code, expiresAt: new Date(Date.now() + body.maxAge) },
               select: selectInviteDefaults,
            });
         }),
      );
      if (invite === undefined) return missingAccess(status);
      if (invite === null) return invalidBody(status);

      const json: APIPostChannelInviteResult = filterInvite(invite);
      return status("Created", json);
   },
   { body: schema, channelPermission: { required: ["CREATE_INVITE"], inaccessible: "missingAccess" } },
);
