CREATE TABLE "Guild" (
    "id" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "ownerId" BIGINT NOT NULL,
    "inviteCode" TEXT,
    "inviteExpiresAt" TIMESTAMP(3),
    CONSTRAINT "Guild_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Guild_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "GuildMember" (
    "guildId" BIGINT NOT NULL,
    "userId" BIGINT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GuildMember_pkey" PRIMARY KEY ("guildId", "userId"),
    CONSTRAINT "GuildMember_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GuildMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "Channel" ADD COLUMN "guildId" BIGINT, ADD COLUMN "categoryId" BIGINT;
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Guild_inviteCode_key" ON "Guild"("inviteCode");
CREATE INDEX "GuildMember_userId_idx" ON "GuildMember"("userId");
CREATE INDEX "Channel_guildId_idx" ON "Channel"("guildId");
CREATE INDEX "Channel_categoryId_idx" ON "Channel"("categoryId");

ALTER TABLE "MessageReference" DROP CONSTRAINT "MessageReference_channelId_fkey";
ALTER TABLE "MessageReference" ADD CONSTRAINT "MessageReference_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
