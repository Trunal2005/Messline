-- AlterTable
ALTER TABLE "Review"
  ADD COLUMN "verifiedDiner" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "hiddenReason" VARCHAR(300),
  ADD COLUMN "hiddenById" TEXT,
  ADD COLUMN "hiddenAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Review_menuItemId_createdAt_idx" ON "Review"("menuItemId", "createdAt");

-- Backfill verifiedDiner for existing reviews where the student has a SERVED booking for the dish
UPDATE "Review" AS r
SET "verifiedDiner" = true
WHERE EXISTS (
  SELECT 1
  FROM "Booking" AS b
  JOIN "Offering" AS o ON o."id" = b."offeringId"
  WHERE b."userId" = r."userId"
    AND o."menuItemId" = r."menuItemId"
    AND b."status" = 'SERVED'
);
