BEGIN;

ALTER TABLE "Channel" RENAME COLUMN "categoryId" TO "parentId";
ALTER INDEX "Channel_categoryId_idx" RENAME TO "Channel_parentId_idx";
ALTER TABLE "Channel" RENAME CONSTRAINT "Channel_categoryId_fkey" TO "Channel_parentId_fkey";

COMMIT;
