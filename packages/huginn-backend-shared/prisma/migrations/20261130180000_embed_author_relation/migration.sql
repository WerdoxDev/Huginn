BEGIN;

CREATE TABLE "EmbedAuthor" (
    "id" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT,
    "iconUrl" TEXT,
    "embedId" BIGINT NOT NULL,

    CONSTRAINT "EmbedAuthor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmbedAuthor_embedId_key" ON "EmbedAuthor"("embedId");

ALTER TABLE "EmbedAuthor" ADD CONSTRAINT "EmbedAuthor_embedId_fkey"
FOREIGN KEY ("embedId") REFERENCES "Embed"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Reuse each embed's ID for its existing author; IDs are unique within each table.
INSERT INTO "EmbedAuthor" ("id", "name", "url", "embedId")
SELECT "id", COALESCE("authorName", ''), "authorUrl", "id"
FROM "Embed"
WHERE "authorName" IS NOT NULL OR "authorUrl" IS NOT NULL;

ALTER TABLE "Embed" DROP COLUMN "authorName", DROP COLUMN "authorUrl";

COMMIT;
