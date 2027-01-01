import assert from "node:assert/strict";
import { BookingStatus, Meal } from "@prisma/client";
import {
  calculateExpectedPlates,
  calculateHistoricalNoShowRate,
  getPrepForecastHistoryStartDate,
} from "../lib/prep-forecast";
import type { PrepService } from "../lib/prep";

function service(
  id: string,
  serviceDate: string,
  meal: Meal,
  bookings: { count: number; status: BookingStatus }[],
): PrepService {
  return {
    id,
    meal,
    serviceDate: new Date(`${serviceDate}T00:00:00.000Z`),
    cutoffAt: new Date(`${serviceDate}T12:00:00.000Z`),
    offerings: [
      {
        id: `${id}-offering`,
        quantityTotal: 100,
        quantityLeft: 0,
        menuItem: { name: "Meal", included: true, priceRupees: null },
        bookings,
      },
    ],
  };
}

const targetDate = new Date("2026-04-04T00:00:00.000Z"); // Saturday
const history = [
  service("mixed", "2026-03-28", Meal.LUNCH, [
    { count: 6, status: BookingStatus.SERVED },
    { count: 4, status: BookingStatus.NO_SHOW },
    { count: 20, status: BookingStatus.CANCELLED },
  ]),
  service("other-meal", "2026-03-28", Meal.DINNER, [
    { count: 100, status: BookingStatus.NO_SHOW },
  ]),
  service("other-weekday", "2026-03-29", Meal.LUNCH, [
    { count: 100, status: BookingStatus.NO_SHOW },
  ]),
];

const rate = calculateHistoricalNoShowRate(history, Meal.LUNCH, targetDate);
assert.equal(rate, 0.4, "rate combines resolved served and no-show plates");
assert.equal(
  calculateExpectedPlates(10, rate),
  6,
  "expected count applies the historical no-show rate",
);
assert.equal(
  calculateExpectedPlates(3, 0.5),
  2,
  "expected count uses Math.round for half plates",
);
assert.equal(calculateExpectedPlates(7, 0), 7, "0% no-shows preserves bookings");
assert.equal(calculateExpectedPlates(7, 1), 0, "100% no-shows yields zero expected plates");

assert.equal(
  calculateHistoricalNoShowRate([], Meal.LUNCH, targetDate),
  null,
  "missing history yields no rate",
);
assert.equal(
  calculateExpectedPlates(
    8,
    calculateHistoricalNoShowRate([], Meal.LUNCH, targetDate),
  ),
  8,
  "missing history falls back to the current booked count",
);

const zeroResolvedHistory = service("cancelled", "2026-03-28", Meal.LUNCH, [
  { count: 5, status: BookingStatus.CANCELLED },
]);
assert.equal(
  calculateHistoricalNoShowRate([zeroResolvedHistory], Meal.LUNCH, targetDate),
  null,
  "cancelled-only history has a zero denominator",
);

assert.equal(
  calculateHistoricalNoShowRate(
    [
      service("all-served", "2026-03-28", Meal.LUNCH, [
        { count: 5, status: BookingStatus.SERVED },
      ]),
    ],
    Meal.LUNCH,
    targetDate,
  ),
  0,
  "all-served history has a 0% no-show rate",
);
assert.equal(
  calculateHistoricalNoShowRate(
    [
      service("all-no-show", "2026-03-28", Meal.LUNCH, [
        { count: 5, status: BookingStatus.NO_SHOW },
      ]),
    ],
    Meal.LUNCH,
    targetDate,
  ),
  1,
  "all-no-show history has a 100% no-show rate",
);

const unresolvedHistory = service("unresolved", "2026-03-28", Meal.LUNCH, [
  { count: 4, status: BookingStatus.SERVED },
  { count: 2, status: BookingStatus.NO_SHOW },
  { count: 3, status: BookingStatus.BOOKED },
]);
assert.equal(
  calculateHistoricalNoShowRate([unresolvedHistory], Meal.LUNCH, targetDate),
  null,
  "services with unresolved bookings are not completed history",
);

const outsideHistoryWindow = service(
  "old",
  "2025-12-27",
  Meal.LUNCH,
  [{ count: 20, status: BookingStatus.NO_SHOW }],
);
const futureHistory = service("future", "2026-04-11", Meal.LUNCH, [
  { count: 20, status: BookingStatus.NO_SHOW },
]);
assert.equal(
  calculateHistoricalNoShowRate(
    [outsideHistoryWindow, futureHistory],
    Meal.LUNCH,
    targetDate,
  ),
  null,
  "history excludes records outside the rolling window and after the target date",
);
assert.equal(
  getPrepForecastHistoryStartDate(targetDate).toISOString(),
  "2026-01-04T00:00:00.000Z",
  "history window starts 90 days before the selected service",
);

console.log("All prep forecast checks passed.");
