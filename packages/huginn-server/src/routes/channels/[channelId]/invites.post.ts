import { invalidBody, missingAccess } from "@huginn/backend-shared";
import { prisma } from "@huginn/backend-shared/database";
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

      const code = randomBytes(24).toString("base64url");

      const invite = idFix(
         await prisma.$transaction(async (tx) => {
            const [guild] = await tx.$queryRaw<{ id: bigint }[]>`
            SELECT id FROM "Guild" WHERE id = ${dbGuildId} FOR KEY SHARE
         `;
            if (!guild) return;

            const [channel] = await tx.$queryRaw<{ id: bigint }[]>`
            SELECT id FROM "Channel" WHERE id = ${dbChannelId} AND "guildId" = ${dbGuildId}
               AND type = ${ChannelType.GUILD_TEXT} AND name IS NOT NULL FOR KEY SHARE
         `;
            if (!channel) return null;

            return tx.invite.create({
               data: { code, guildId: dbGuildId, channelId: dbChannelId, type: InviteType.GUILD, inviterId, expiresAt: new Date(Date.now() + body.maxAge) },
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
