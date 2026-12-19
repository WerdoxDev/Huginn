ALTER TABLE "GuildRole"
    ADD COLUMN "color" TEXT,
    ADD COLUMN "hoist" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "icon" TEXT,
    ADD COLUMN "mentionable" BOOLEAN NOT NULL DEFAULT false;
