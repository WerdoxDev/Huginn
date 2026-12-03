/*
  Warnings:

  - You are about to drop the column `url` on the `EmbedFooter` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "EmbedFooter" DROP COLUMN "url",
ADD COLUMN     "iconUrl" TEXT;
