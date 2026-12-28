-- AlterTable
ALTER TABLE "Booking"
  ADD COLUMN "unitPriceRupeesSnapshot" INTEGER,
  ADD COLUMN "dishNameSnapshot" TEXT,
  ADD COLUMN "includedSnapshot" BOOLEAN,
  ADD COLUMN "cancelledRestocked" BOOLEAN;

-- Backfill snapshot columns for existing historical bookings
UPDATE "Booking" AS b
SET
  "dishNameSnapshot" = m."name",
  "includedSnapshot" = m."included",
  "unitPriceRupeesSnapshot" = m."priceRupees"
FROM "Offering" AS o
JOIN "MenuItem" AS m ON m."id" = o."menuItemId"
WHERE b."offeringId" = o."id"
  AND b."dishNameSnapshot" IS NULL;
