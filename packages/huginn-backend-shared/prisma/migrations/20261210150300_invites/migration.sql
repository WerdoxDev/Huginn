BEGIN;

CREATE TYPE "InviteType" AS ENUM ('GUILD');

ALTER TABLE "Guild" ADD COLUMN "description" TEXT, ADD COLUMN "icon" TEXT;
CREATE UNIQUE INDEX "Channel_id_guildId_key" ON "Channel"("id", "guildId");

CREATE TABLE "Invite" (
    "code" TEXT NOT NULL,
    "type" "InviteType" NOT NULL DEFAULT 'GUILD',
    "guildId" BIGINT NOT NULL,
    "channelId" BIGINT NOT NULL,
    "inviterId" BIGINT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invite_pkey" PRIMARY KEY ("code"),
    CONSTRAINT "Invite_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Invite_channelId_guildId_fkey" FOREIGN KEY ("channelId", "guildId") REFERENCES "Channel"("id", "guildId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Invite_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "Invite_guildId_expiresAt_idx" ON "Invite"("guildId", "expiresAt");
CREATE INDEX "Invite_channelId_guildId_idx" ON "Invite"("channelId", "guildId");
CREATE INDEX "Invite_inviterId_idx" ON "Invite"("inviterId");

-- Guild text channels use ChannelType.GUILD_TEXT (2).
INSERT INTO "Invite" ("code", "guildId", "channelId", "inviterId", "expiresAt")
SELECT g."inviteCode", g.id, c.id, g."ownerId", g."inviteExpiresAt"
FROM "Guild" g
CROSS JOIN LATERAL (
    SELECT id
    FROM "Channel"
    WHERE "guildId" = g.id AND type = 2 AND name IS NOT NULL
    ORDER BY "createdAt", id
    LIMIT 1
) c
WHERE g."inviteCode" IS NOT NULL AND g."inviteExpiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC');

ALTER TABLE "Guild" DROP COLUMN "inviteCode", DROP COLUMN "inviteExpiresAt";

COMMIT;
