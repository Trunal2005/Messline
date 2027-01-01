import assert from "node:assert/strict";
import { BookingStatus } from "@prisma/client";
import {
  calculateConsumptionMetrics,
  calculateRevenueMetrics,
  getDefaultReportRange,
  parseReportDate,
  toInputDate,
  buildCSV,
  escapeCSVField,
} from "../lib/reports";

console.log("Running reconciliation & audit tests for meal consumption & revenue reports...");

// 1. Seed bookings across served, no-show, cancelled (restocked + post-cutoff), and active booked
// quantityTotal = 10, quantityLeft = 2 => finalCookCount = 8
// Active/served/noShow = 3 + 2 + 1 = 6; totalCancelled = 3 => 2 post-cutoff, 1 pre-cutoff (restocked)
const bookings = [
  { count: 3, status: BookingStatus.BOOKED },
  { count: 2, status: BookingStatus.SERVED },
  { count: 1, status: BookingStatus.NO_SHOW },
  { count: 3, status: BookingStatus.CANCELLED },
];

console.log("Testing calculateConsumptionMetrics...");
const consumption = calculateConsumptionMetrics(bookings, 10, 2);

// Verification:
// Total cooked = 3 (active) + 2 (served) + 1 (no-show) + 2 (cancelled post-cutoff) = 8
assert.equal(consumption.totalCooked, 8, "Total cooked must include active, served, no-show, and post-cutoff cancelled");
assert.equal(consumption.served, 2, "Served plates must match");
assert.equal(consumption.noShow, 1, "No-show plates must match");
assert.equal(consumption.cancelledPreCutoff, 1, "Pre-cutoff cancelled must match");
assert.equal(consumption.cancelledPostCutoff, 2, "Post-cutoff cancelled must match");

// Wastage = 1 (no-show) + 2 (post-cutoff cancelled) = 3
assert.equal(consumption.wastageCount, 3, "Wastage must equal no-show + post-cutoff cancelled");
// Wastage % = round(3 / 8 * 100) = 38%
assert.equal(consumption.wastagePercent, 38, "Wastage percentage must be correctly rounded");

console.log("✓ Consumption metrics match expected audit numbers.");

// 2. Extra dish revenue calculations
console.log("Testing calculateRevenueMetrics...");
const priceRupees = 50;
const revenue = calculateRevenueMetrics(bookings, 10, 2, priceRupees);

// Sold count = 3 (booked) + 2 (served) + 1 (no-show) + 2 (post-cutoff cancelled) = 8
assert.equal(revenue.totalSold, 8, "Total sold must equal 8 plates");
assert.equal(revenue.servedCount, 2, "Served count must equal 2");
assert.equal(revenue.noShowCount, 1, "No show count must equal 1");

// Revenue calculations:
// Total revenue = 8 * 50 = 400
assert.equal(revenue.totalRevenueRupees, 400, "Total revenue must be 8 * 50 = 400");
// Served revenue = 2 * 50 = 100
assert.equal(revenue.servedRevenueRupees, 100, "Served revenue must be 2 * 50 = 100");
// No-show / post-cutoff revenue = (1 + 2) * 50 = 150
assert.equal(revenue.noShowRevenueRupees, 150, "No-show + post-cutoff cancellation revenue must be 150");

console.log("✓ Revenue metrics match expected audit numbers.");

// 3. Edge Cases
console.log("Testing edge cases...");
const emptyConsumption = calculateConsumptionMetrics([], 10, 10);
assert.equal(emptyConsumption.totalCooked, 0);
assert.equal(emptyConsumption.wastageCount, 0);
assert.equal(emptyConsumption.wastagePercent, 0, "Empty bookings yield 0% wastage");

const allServed = calculateConsumptionMetrics(
  [{ count: 5, status: BookingStatus.SERVED }],
  5,
  0
);
assert.equal(allServed.totalCooked, 5);
assert.equal(allServed.wastageCount, 0);
assert.equal(allServed.wastagePercent, 0, "All served yields 0% wastage");

const allWasted = calculateConsumptionMetrics(
  [
    { count: 3, status: BookingStatus.NO_SHOW },
    { count: 2, status: BookingStatus.CANCELLED },
  ],
  5,
  0
);
assert.equal(allWasted.totalCooked, 5);
assert.equal(allWasted.wastageCount, 5);
assert.equal(allWasted.wastagePercent, 100, "All no-show / post-cutoff yields 100% wastage");

// 4. CSV Escaping, Formula Injection & Date helpers
console.log("Testing CSV builder and date formatting...");
assert.equal(escapeCSVField('Test "Special" Dish'), '"Test ""Special"" Dish"');
assert.equal(escapeCSVField("Dish, with comma"), '"Dish, with comma"');
assert.equal(escapeCSVField("NormalDish"), "NormalDish");
assert.equal(escapeCSVField("=cmd|'/C calc'!A0"), "'=cmd|'/C calc'!A0");
assert.equal(escapeCSVField("+1+1"), "'+1+1");
assert.equal(escapeCSVField("-100"), "'-100");
assert.equal(escapeCSVField("@SUM(A1:A2)"), "'@SUM(A1:A2)");
assert.equal(escapeCSVField(" =SUM(A1:A2)"), "' =SUM(A1:A2)");
assert.equal(escapeCSVField("  +1+1"), "'  +1+1");

const fallback = new Date(Date.UTC(2026, 3, 1));
assert.equal(parseReportDate("2026-04-15", fallback).toISOString(), "2026-04-15T00:00:00.000Z");
assert.equal(parseReportDate("2026-02-30", fallback).toISOString(), fallback.toISOString());

// 2026-04-15T20:00:00Z is 2026-04-16T01:30:00+05:30 in IST
const istMidnightBoundary = new Date("2026-04-15T20:00:00.000Z");
const range = getDefaultReportRange(istMidnightBoundary);
assert.equal(toInputDate(range.startDate), "2026-04-09");
assert.equal(toInputDate(range.endDate), "2026-04-17");

const csvResult = buildCSV(["Name", "Count"], [["Biryani", 10], ['Kheer, "Sweet"', 5]]);
assert.equal(
  csvResult,
  'Name,Count\nBiryani,10\n"Kheer, ""Sweet""",5'
);

const d = new Date(Date.UTC(2026, 3, 15)); // 2026-04-15
assert.equal(toInputDate(d), "2026-04-15");

console.log("✓ All report audit, calculation, and CSV checks passed successfully.");
