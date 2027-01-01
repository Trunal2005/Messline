import assert from "node:assert/strict";
import { BookingStatus, Meal } from "@prisma/client";
import {
  buildSecretaryMonthlyBillingSummary,
  buildStudentMonthlyStatement,
  classifyBookingCharge,
  formatStudentBillingCsv,
  parseBillingMonth,
  type BillingBookingRecord,
} from "../lib/billing";

function makeRecord(overrides: Partial<BillingBookingRecord> = {}): BillingBookingRecord {
  return {
    id: "b1",
    userId: "u1",
    userName: "Asha",
    userEmail: "asha@messline.test",
    count: 2,
    status: BookingStatus.SERVED,
    unitPriceRupeesSnapshot: 60,
    dishNameSnapshot: "Chicken Biryani",
    includedSnapshot: false,
    cancelledRestocked: null,
    updatedAt: new Date("2026-12-10T05:00:00.000Z"),
    serviceDate: new Date("2026-12-10T00:00:00.000Z"),
    meal: Meal.LUNCH,
    cutoffAt: new Date("2026-12-10T06:00:00.000Z"),
    fallbackDishName: "Renamed Biryani",
    fallbackIncluded: false,
    fallbackPriceRupees: 999,
    ...overrides,
  };
}

function testIstMonthParsing() {
  // 2026-11-30T23:30:00Z is already 2026-12-01 05:00 IST.
  const range = parseBillingMonth(undefined, new Date("2026-11-30T23:30:00.000Z"));
  assert.equal(range.monthKey, "2026-12");
  assert.equal(range.startDate.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(range.endDate.toISOString(), "2026-12-31T00:00:00.000Z");

  const explicit = parseBillingMonth("2026-02");
  assert.equal(explicit.monthKey, "2026-02");
  assert.equal(explicit.endDate.toISOString(), "2026-02-28T00:00:00.000Z");
}

function testSnapshotPrecedenceAndClassification() {
  // Snapshot price (60) and name ("Chicken Biryani") must win over live fallback (999 / "Renamed Biryani").
  const served = classifyBookingCharge(makeRecord({ status: BookingStatus.SERVED, count: 2 }));
  assert.equal(served.classification, "BILLABLE_SERVED");
  assert.equal(served.dishName, "Chicken Biryani");
  assert.equal(served.unitPriceRupees, 60);
  assert.equal(served.billedRupees, 120);

  const included = classifyBookingCharge(makeRecord({ includedSnapshot: true, unitPriceRupeesSnapshot: null }));
  assert.equal(included.classification, "INCLUDED");
  assert.equal(included.billedRupees, 0);

  const preCutoff = classifyBookingCharge(
    makeRecord({ status: BookingStatus.CANCELLED, cancelledRestocked: true }),
  );
  assert.equal(preCutoff.classification, "WAIVED_PRE_CUTOFF_CANCEL");
  assert.equal(preCutoff.billedRupees, 0);

  const postCutoff = classifyBookingCharge(
    makeRecord({ status: BookingStatus.CANCELLED, cancelledRestocked: false }),
  );
  assert.equal(postCutoff.classification, "BILLABLE_POST_CUTOFF_CANCEL");
  assert.equal(postCutoff.billedRupees, 120);

  const open = classifyBookingCharge(makeRecord({ status: BookingStatus.BOOKED, count: 1 }));
  assert.equal(open.classification, "PENDING_OPEN");
  assert.equal(open.billedRupees, 0);
  assert.equal(open.pendingRupees, 60);
}

function testStatementSummaryAndCsvNeutralization() {
  const range = parseBillingMonth("2026-12");
  const records: BillingBookingRecord[] = [
    makeRecord({ id: "b1", status: BookingStatus.SERVED, count: 2, unitPriceRupeesSnapshot: 60 }),
    makeRecord({ id: "b2", status: BookingStatus.NO_SHOW, count: 1, unitPriceRupeesSnapshot: 50 }),
    makeRecord({ id: "b3", status: BookingStatus.CANCELLED, cancelledRestocked: true, count: 1, unitPriceRupeesSnapshot: 80 }),
    makeRecord({ id: "b4", status: BookingStatus.CANCELLED, cancelledRestocked: false, count: 1, unitPriceRupeesSnapshot: 40 }),
    makeRecord({ id: "b5", status: BookingStatus.BOOKED, count: 1, unitPriceRupeesSnapshot: 70, dishNameSnapshot: "  =SUM(A1:A2)" }),
    makeRecord({ id: "b6", includedSnapshot: true, unitPriceRupeesSnapshot: null }),
  ];

  const statement = buildStudentMonthlyStatement("u1", range, records);
  assert.equal(statement.items.length, 5);
  assert.equal(statement.finalizedTotalRupees, 120 + 50 + 40);
  assert.equal(statement.pendingTotalRupees, 70);
  assert.equal(statement.servedCount, 2);
  assert.equal(statement.noShowCount, 1);
  assert.equal(statement.postCutoffCancelCount, 1);
  assert.equal(statement.waivedCount, 1);
  assert.equal(statement.pendingCount, 1);

  const csv = formatStudentBillingCsv(statement);
  // Formula prefix (even after leading whitespace) must be neutralized by lib/reports.ts escapeCSVField
  assert.ok(csv.includes("'  =SUM(A1:A2)"), `Expected neutralized CSV formula, got:\n${csv}`);

  const secretary = buildSecretaryMonthlyBillingSummary(range, records);
  assert.equal(secretary.rows.length, 1);
  assert.equal(secretary.totalFinalizedRupees, 210);
  assert.equal(secretary.totalPendingRupees, 70);
}

testIstMonthParsing();
testSnapshotPrecedenceAndClassification();
testStatementSummaryAndCsvNeutralization();
console.log("All billing ledger checks passed.");
