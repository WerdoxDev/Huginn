-- Guild text channels use ChannelType.GUILD_TEXT (2).
INSERT INTO "ReadState" ("channelId", "userId")
SELECT c.id, gm."userId"
FROM "GuildMember" gm
JOIN "Channel" c ON c."guildId" = gm."guildId" AND c.type = 2
ON CONFLICT ("channelId", "userId") DO NOTHING;
