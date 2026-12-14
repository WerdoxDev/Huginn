import { invalidBody, missingAccess, verifyJwt } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
import { selectInviteDefaults } from "@huginn/backend-shared/database/common";
import { ChannelType, idFix, InviteType, type APIPostInviteResult } from "@huginnjs/shared";
import Elysia, { t } from "elysia";
import { randomBytes } from "node:crypto";

import { filterInvite } from "#utils/helpers";

const schema = t.Object({ maxAge: t.Number({ minimum: 0 }) });

export const postChannelInvite = new Elysia().use(verifyJwt()).post(
   "/api/channels/:channelId/invites",
   async ({ params, body, tokenPayload, status }) => {
      const channelId = BigInt(params.channelId);
      const inviterId = BigInt(tokenPayload.id);

      const code = randomBytes(24).toString("base64url");

      const invite = idFix(
         await prisma.$transaction(async (tx) => {
            const [guild] = await tx.$queryRaw<{ id: bigint }[]>`
            SELECT id FROM "Guild"
            WHERE id = (SELECT "guildId" FROM "Channel" WHERE id = ${channelId})
               AND "ownerId" = ${inviterId}
            FOR KEY SHARE
         `;
            if (!guild) return;

            const guildId = guild.id;
            const [channel] = await tx.$queryRaw<{ id: bigint }[]>`
            SELECT id FROM "Channel" WHERE id = ${channelId} AND "guildId" = ${guildId}
               AND type = ${ChannelType.GUILD_TEXT} AND name IS NOT NULL FOR KEY SHARE
         `;
            if (!channel) return null;

            return tx.invite.create({
               data: { code, guildId, channelId, type: InviteType.GUILD, inviterId, expiresAt: new Date(Date.now() + body.maxAge) },
               select: selectInviteDefaults,
            });
         }),
      );
      if (invite === undefined) return missingAccess(status);
      if (invite === null) return invalidBody(status);

      const json: APIPostInviteResult = filterInvite(invite);
      return status("Created", json);
   },
   { body: schema },
);
