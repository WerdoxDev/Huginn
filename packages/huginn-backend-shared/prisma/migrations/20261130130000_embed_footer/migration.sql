CREATE TABLE "EmbedFooter" (
    "id" BIGINT NOT NULL,
    "text" TEXT NOT NULL,
    "url" TEXT,
    "embedId" BIGINT NOT NULL,

    CONSTRAINT "EmbedFooter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmbedFooter_embedId_key" ON "EmbedFooter"("embedId");

ALTER TABLE "EmbedFooter" ADD CONSTRAINT "EmbedFooter_embedId_fkey"
FOREIGN KEY ("embedId") REFERENCES "Embed"("id") ON DELETE CASCADE ON UPDATE CASCADE;
