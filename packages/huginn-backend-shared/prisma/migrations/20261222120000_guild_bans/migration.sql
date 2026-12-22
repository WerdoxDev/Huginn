-- CreateTable
CREATE TABLE "GuildBans" (
    "guildId" BIGINT NOT NULL,
    "userId" BIGINT NOT NULL,
    "bannedBy" BIGINT,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuildBans_pkey" PRIMARY KEY ("guildId","userId")
);

-- CreateIndex
CREATE INDEX "GuildBans_userId_idx" ON "GuildBans"("userId");

-- CreateIndex
CREATE INDEX "GuildBans_bannedBy_idx" ON "GuildBans"("bannedBy");

-- AddForeignKey
ALTER TABLE "GuildBans" ADD CONSTRAINT "GuildBans_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuildBans" ADD CONSTRAINT "GuildBans_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuildBans" ADD CONSTRAINT "GuildBans_bannedBy_fkey" FOREIGN KEY ("bannedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
