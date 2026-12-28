import type { PrismaClient } from "@prisma/client";

export type InvariantCode =
  | "OFFERING_NEGATIVE_STOCK"
  | "OFFERING_OVERSTOCK"
  | "OFFERING_NON_POSITIVE_TOTAL"
  | "DUPLICATE_OPEN_BOOKING"
  | "BOOKING_NON_POSITIVE_COUNT"
  | "MENU_ITEM_PRICE_RULE_VIOLATION"
  | "PUBLISHED_SERVICE_EMPTY";

export type InvariantCheckResult = {
  code: InvariantCode;
  description: string;
  ok: boolean;
  violationCount: number;
  sampleIds: string[];
};

export type InvariantReport = {
  ok: boolean;
  checkedAt: string;
  totalViolations: number;
  checks: InvariantCheckResult[];
};

export function summarizeInvariantChecks(
  checks: InvariantCheckResult[],
  now: Date = new Date(),
): InvariantReport {
  const totalViolations = checks.reduce((sum, check) => sum + check.violationCount, 0);
  return {
    ok: totalViolations === 0,
    checkedAt: now.toISOString(),
    totalViolations,
    checks,
  };
}

function buildCheck(
  code: InvariantCode,
  description: string,
  ids: string[],
): InvariantCheckResult {
  return {
    code,
    description,
    ok: ids.length === 0,
    violationCount: ids.length,
    sampleIds: ids.slice(0, 20),
  };
}

/**
 * Strictly read-only verifier checking all 7 core Messline domain invariants
 * defined in `docs/rules.md`. Safe to run against production or CI databases.
 */
export async function verifyDomainInvariants(
  prisma: PrismaClient,
): Promise<InvariantReport> {
  const [
    negativeStock,
    overstock,
    nonPositiveTotal,
    duplicateOpenBookings,
    nonPositiveBookingCounts,
    priceRuleViolations,
    emptyPublishedServices,
  ] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Offering" WHERE "quantityLeft" < 0 ORDER BY id ASC
    `,
    prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Offering" WHERE "quantityLeft" > "quantityTotal" ORDER BY id ASC
    `,
    prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Offering" WHERE "quantityTotal" <= 0 ORDER BY id ASC
    `,
    prisma.$queryRaw<{ key: string }[]>`
      SELECT ("userId" || ':' || "offeringId") AS key
      FROM "Booking"
      WHERE status = 'BOOKED'
      GROUP BY "userId", "offeringId"
      HAVING COUNT(*) > 1
      ORDER BY key ASC
    `,
    prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Booking" WHERE count <= 0 ORDER BY id ASC
    `,
    prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "MenuItem"
      WHERE (included = true AND "priceRupees" IS NOT NULL)
         OR (included = false AND ("priceRupees" IS NULL OR "priceRupees" <= 0))
      ORDER BY id ASC
    `,
    prisma.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM "Service" s
      LEFT JOIN "Offering" o ON o."serviceId" = s.id
      WHERE s.published = true
      GROUP BY s.id
      HAVING COUNT(o.id) = 0
      ORDER BY s.id ASC
    `,
  ]);

  const checks: InvariantCheckResult[] = [
    buildCheck(
      "OFFERING_NEGATIVE_STOCK",
      "Offering.quantityLeft must never be negative",
      negativeStock.map((r) => r.id),
    ),
    buildCheck(
      "OFFERING_OVERSTOCK",
      "Offering.quantityLeft must never exceed quantityTotal",
      overstock.map((r) => r.id),
    ),
    buildCheck(
      "OFFERING_NON_POSITIVE_TOTAL",
      "Offering.quantityTotal must be a positive integer",
      nonPositiveTotal.map((r) => r.id),
    ),
    buildCheck(
      "DUPLICATE_OPEN_BOOKING",
      "At most one BOOKED row per (userId, offeringId)",
      duplicateOpenBookings.map((r) => r.key),
    ),
    buildCheck(
      "BOOKING_NON_POSITIVE_COUNT",
      "Booking.count must be a positive integer",
      nonPositiveBookingCounts.map((r) => r.id),
    ),
    buildCheck(
      "MENU_ITEM_PRICE_RULE_VIOLATION",
      "Included dishes must have null priceRupees; extras must have positive priceRupees",
      priceRuleViolations.map((r) => r.id),
    ),
    buildCheck(
      "PUBLISHED_SERVICE_EMPTY",
      "Published services must contain at least one offering",
      emptyPublishedServices.map((r) => r.id),
    ),
  ];

  return summarizeInvariantChecks(checks);
}
