BEGIN;

CREATE TABLE "GuildRole" (
    "id" BIGINT NOT NULL,
    "guildId" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" BIGINT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "GuildRole_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GuildRole_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "GuildRole_id_guildId_key" ON "GuildRole"("id", "guildId");

CREATE TABLE "GuildMemberRole" (
    "guildId" BIGINT NOT NULL,
    "userId" BIGINT NOT NULL,
    "roleId" BIGINT NOT NULL,

    CONSTRAINT "GuildMemberRole_pkey" PRIMARY KEY ("guildId", "userId", "roleId"),
    CONSTRAINT "GuildMemberRole_guildId_userId_fkey" FOREIGN KEY ("guildId", "userId") REFERENCES "GuildMember"("guildId", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GuildMemberRole_roleId_guildId_fkey" FOREIGN KEY ("roleId", "guildId") REFERENCES "GuildRole"("id", "guildId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ChannelOverwrite" (
    "id" BIGSERIAL NOT NULL,
    "guildId" BIGINT NOT NULL,
    "channelId" BIGINT NOT NULL,
    "roleId" BIGINT,
    "userId" BIGINT,
    "allow" BIGINT NOT NULL DEFAULT 0,
    "deny" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "ChannelOverwrite_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ChannelOverwrite_target_check" CHECK (("roleId" IS NULL) <> ("userId" IS NULL)),
    CONSTRAINT "ChannelOverwrite_channelId_guildId_fkey" FOREIGN KEY ("channelId", "guildId") REFERENCES "Channel"("id", "guildId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChannelOverwrite_roleId_guildId_fkey" FOREIGN KEY ("roleId", "guildId") REFERENCES "GuildRole"("id", "guildId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChannelOverwrite_guildId_userId_fkey" FOREIGN KEY ("guildId", "userId") REFERENCES "GuildMember"("guildId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "UserBlock" (
    "blockerId" BIGINT NOT NULL,
    "blockedId" BIGINT NOT NULL,

    CONSTRAINT "UserBlock_pkey" PRIMARY KEY ("blockerId", "blockedId"),
    CONSTRAINT "UserBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "UserBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "GuildRole_guildId_idx" ON "GuildRole"("guildId");
CREATE INDEX "GuildMemberRole_roleId_guildId_idx" ON "GuildMemberRole"("roleId", "guildId");
CREATE INDEX "ChannelOverwrite_roleId_guildId_idx" ON "ChannelOverwrite"("roleId", "guildId");
CREATE INDEX "ChannelOverwrite_guildId_userId_idx" ON "ChannelOverwrite"("guildId", "userId");
CREATE UNIQUE INDEX "ChannelOverwrite_channelId_roleId_key" ON "ChannelOverwrite"("channelId", "roleId");
CREATE UNIQUE INDEX "ChannelOverwrite_channelId_userId_key" ON "ChannelOverwrite"("channelId", "userId");

COMMIT;
