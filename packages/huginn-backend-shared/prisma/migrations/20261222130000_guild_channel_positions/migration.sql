ALTER TABLE "Channel" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

WITH ordered AS (
   SELECT "id", ROW_NUMBER() OVER (PARTITION BY "guildId" ORDER BY "createdAt", "id") - 1 AS position
   FROM "Channel"
   WHERE "guildId" IS NOT NULL
)
UPDATE "Channel" AS channel
SET "position" = ordered.position
FROM ordered
WHERE channel."id" = ordered."id";
