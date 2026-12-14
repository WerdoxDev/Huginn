-- Grant VIEW_CHANNEL, READ_MESSAGE_HISTORY, SEND_MESSAGES, and ATTACH_FILES.
INSERT INTO "GuildRole" ("id", "guildId", "name", "permissions", "position")
SELECT "id", "id", '@everyone', (1::bigint << 10) | (1::bigint << 16) | (1::bigint << 11) | (1::bigint << 15), 0
FROM "Guild"
ON CONFLICT ("id") DO NOTHING;
