ALTER TABLE "Channel" ADD COLUMN "parentId" BIGINT;

CREATE INDEX "Channel_parentId_idx" ON "Channel"("parentId");

ALTER TABLE "Channel" ADD CONSTRAINT "Channel_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
