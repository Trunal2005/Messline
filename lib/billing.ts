import { BookingStatus, Meal } from "@prisma/client";
import { prisma } from "./db";
import { buildCSV, toInputDate } from "./reports";
import { getISTServiceDate } from "./service-date";

export type BillingChargeClassification =
  | "INCLUDED"
  | "BILLABLE_SERVED"
  | "BILLABLE_NO_SHOW"
  | "BILLABLE_POST_CUTOFF_CANCEL"
  | "WAIVED_PRE_CUTOFF_CANCEL"
  | "PENDING_OPEN";

export type BillingBookingRecord = {
  id: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  count: number;
  status: BookingStatus;
  unitPriceRupeesSnapshot: number | null;
  dishNameSnapshot: string | null;
  includedSnapshot: boolean | null;
  cancelledRestocked: boolean | null;
  updatedAt: Date;
  serviceDate: Date;
  meal: Meal;
  cutoffAt: Date;
  fallbackDishName: string;
  fallbackIncluded: boolean;
  fallbackPriceRupees: number | null;
};

export type BillingLineItem = {
  bookingId: string;
  serviceDate: string;
  meal: Meal;
  dishName: string;
  count: number;
  unitPriceRupees: number;
  status: BookingStatus;
  classification: Exclude<BillingChargeClassification, "INCLUDED">;
  billedRupees: number;
  pendingRupees: number;
};

export type BillingMonthRange = {
  year: number;
  month: number; // 1..12
  monthKey: string; // YYYY-MM
  label: string;
  startDate: Date;
  endDate: Date;
};

export type StudentMonthlyStatement = {
  userId: string;
  range: BillingMonthRange;
  items: BillingLineItem[];
  finalizedTotalRupees: number;
  pendingTotalRupees: number;
  servedCount: number;
  noShowCount: number;
  postCutoffCancelCount: number;
  waivedCount: number;
  pendingCount: number;
};

export type SecretaryStudentBillingRow = {
  userId: string;
  name: string;
  email: string;
  finalizedTotalRupees: number;
  pendingTotalRupees: number;
  servedCount: number;
  noShowCount: number;
  postCutoffCancelCount: number;
  waivedCount: number;
};

export type SecretaryMonthlyBillingSummary = {
  range: BillingMonthRange;
  rows: SecretaryStudentBillingRow[];
  totalFinalizedRupees: number;
  totalPendingRupees: number;
};

export function getMonthRange(year: number, month: number): BillingMonthRange {
  const safeYear = Math.max(2020, Math.min(2100, Math.trunc(year)));
  const safeMonth = Math.max(1, Math.min(12, Math.trunc(month)));
  const startDate = new Date(Date.UTC(safeYear, safeMonth - 1, 1));
  const endDate = new Date(Date.UTC(safeYear, safeMonth, 0));
  const monthKey = `${safeYear}-${String(safeMonth).padStart(2, "0")}`;
  const label = startDate.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return { year: safeYear, month: safeMonth, monthKey, label, startDate, endDate };
}

export function parseBillingMonth(
  rawMonth: string | null | undefined,
  now: Date = new Date(),
): BillingMonthRange {
  if (rawMonth && /^\d{4}-\d{2}$/.test(rawMonth.trim())) {
    const [yStr, mStr] = rawMonth.trim().split("-");
    const y = Number(yStr);
    const m = Number(mStr);
    if (y >= 2020 && y <= 2100 && m >= 1 && m <= 12) {
      return getMonthRange(y, m);
    }
  }
  const todayIst = getISTServiceDate(now);
  return getMonthRange(todayIst.getUTCFullYear(), todayIst.getUTCMonth() + 1);
}

export function classifyBookingCharge(record: BillingBookingRecord): {
  classification: BillingChargeClassification;
  dishName: string;
  unitPriceRupees: number;
  billedRupees: number;
  pendingRupees: number;
} {
  const dishName = record.dishNameSnapshot ?? record.fallbackDishName;
  const included = record.includedSnapshot ?? record.fallbackIncluded;
  const rawPrice = record.unitPriceRupeesSnapshot ?? record.fallbackPriceRupees;

  if (included || rawPrice === null || rawPrice <= 0) {
    return {
      classification: "INCLUDED",
      dishName,
      unitPriceRupees: 0,
      billedRupees: 0,
      pendingRupees: 0,
    };
  }

  const lineAmount = rawPrice * record.count;

  switch (record.status) {
    case BookingStatus.SERVED:
      return {
        classification: "BILLABLE_SERVED",
        dishName,
        unitPriceRupees: rawPrice,
        billedRupees: lineAmount,
        pendingRupees: 0,
      };
    case BookingStatus.NO_SHOW:
      return {
        classification: "BILLABLE_NO_SHOW",
        dishName,
        unitPriceRupees: rawPrice,
        billedRupees: lineAmount,
        pendingRupees: 0,
      };
    case BookingStatus.CANCELLED: {
      // Prefer the atomic cancelledRestocked flag recorded at cancel time.
      // For legacy rows without the flag, fall back to updatedAt < cutoffAt.
      const restocked =
        record.cancelledRestocked !== null
          ? record.cancelledRestocked
          : record.updatedAt.getTime() < record.cutoffAt.getTime();
      if (restocked) {
        return {
          classification: "WAIVED_PRE_CUTOFF_CANCEL",
          dishName,
          unitPriceRupees: rawPrice,
          billedRupees: 0,
          pendingRupees: 0,
        };
      }
      return {
        classification: "BILLABLE_POST_CUTOFF_CANCEL",
        dishName,
        unitPriceRupees: rawPrice,
        billedRupees: lineAmount,
        pendingRupees: 0,
      };
    }
    case BookingStatus.BOOKED:
    default:
      return {
        classification: "PENDING_OPEN",
        dishName,
        unitPriceRupees: rawPrice,
        billedRupees: 0,
        pendingRupees: lineAmount,
      };
  }
}

export function buildStudentMonthlyStatement(
  userId: string,
  range: BillingMonthRange,
  records: BillingBookingRecord[],
): StudentMonthlyStatement {
  const items: BillingLineItem[] = [];
  let finalizedTotalRupees = 0;
  let pendingTotalRupees = 0;
  let servedCount = 0;
  let noShowCount = 0;
  let postCutoffCancelCount = 0;
  let waivedCount = 0;
  let pendingCount = 0;

  for (const record of records) {
    const result = classifyBookingCharge(record);
    if (result.classification === "INCLUDED") continue;

    finalizedTotalRupees += result.billedRupees;
    pendingTotalRupees += result.pendingRupees;

    switch (result.classification) {
      case "BILLABLE_SERVED":
        servedCount += record.count;
        break;
      case "BILLABLE_NO_SHOW":
        noShowCount += record.count;
        break;
      case "BILLABLE_POST_CUTOFF_CANCEL":
        postCutoffCancelCount += record.count;
        break;
      case "WAIVED_PRE_CUTOFF_CANCEL":
        waivedCount += record.count;
        break;
      case "PENDING_OPEN":
        pendingCount += record.count;
        break;
    }

    items.push({
      bookingId: record.id,
      serviceDate: toInputDate(record.serviceDate),
      meal: record.meal,
      dishName: result.dishName,
      count: record.count,
      unitPriceRupees: result.unitPriceRupees,
      status: record.status,
      classification: result.classification,
      billedRupees: result.billedRupees,
      pendingRupees: result.pendingRupees,
    });
  }

  return {
    userId,
    range,
    items,
    finalizedTotalRupees,
    pendingTotalRupees,
    servedCount,
    noShowCount,
    postCutoffCancelCount,
    waivedCount,
    pendingCount,
  };
}

export function buildSecretaryMonthlyBillingSummary(
  range: BillingMonthRange,
  records: BillingBookingRecord[],
): SecretaryMonthlyBillingSummary {
  const byUser = new Map<string, SecretaryStudentBillingRow>();

  for (const record of records) {
    const result = classifyBookingCharge(record);
    if (result.classification === "INCLUDED") continue;

    let row = byUser.get(record.userId);
    if (!row) {
      row = {
        userId: record.userId,
        name: record.userName ?? "Unknown Student",
        email: record.userEmail ?? "",
        finalizedTotalRupees: 0,
        pendingTotalRupees: 0,
        servedCount: 0,
        noShowCount: 0,
        postCutoffCancelCount: 0,
        waivedCount: 0,
      };
      byUser.set(record.userId, row);
    }

    row.finalizedTotalRupees += result.billedRupees;
    row.pendingTotalRupees += result.pendingRupees;

    switch (result.classification) {
      case "BILLABLE_SERVED":
        row.servedCount += record.count;
        break;
      case "BILLABLE_NO_SHOW":
        row.noShowCount += record.count;
        break;
      case "BILLABLE_POST_CUTOFF_CANCEL":
        row.postCutoffCancelCount += record.count;
        break;
      case "WAIVED_PRE_CUTOFF_CANCEL":
        row.waivedCount += record.count;
        break;
    }
  }

  const rows = Array.from(byUser.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const totalFinalizedRupees = rows.reduce((sum, r) => sum + r.finalizedTotalRupees, 0);
  const totalPendingRupees = rows.reduce((sum, r) => sum + r.pendingTotalRupees, 0);

  return { range, rows, totalFinalizedRupees, totalPendingRupees };
}

function mapPrismaBooking(row: {
  id: string;
  userId: string;
  count: number;
  status: BookingStatus;
  unitPriceRupeesSnapshot: number | null;
  dishNameSnapshot: string | null;
  includedSnapshot: boolean | null;
  cancelledRestocked: boolean | null;
  updatedAt: Date;
  user?: { name: string; email: string };
  offering: {
    service: { serviceDate: Date; meal: Meal; cutoffAt: Date };
    menuItem: { name: string; included: boolean; priceRupees: number | null };
  };
}): BillingBookingRecord {
  return {
    id: row.id,
    userId: row.userId,
    userName: row.user?.name,
    userEmail: row.user?.email,
    count: row.count,
    status: row.status,
    unitPriceRupeesSnapshot: row.unitPriceRupeesSnapshot,
    dishNameSnapshot: row.dishNameSnapshot,
    includedSnapshot: row.includedSnapshot,
    cancelledRestocked: row.cancelledRestocked,
    updatedAt: row.updatedAt,
    serviceDate: row.offering.service.serviceDate,
    meal: row.offering.service.meal,
    cutoffAt: row.offering.service.cutoffAt,
    fallbackDishName: row.offering.menuItem.name,
    fallbackIncluded: row.offering.menuItem.included,
    fallbackPriceRupees: row.offering.menuItem.priceRupees,
  };
}

export async function getStudentMonthlyStatement(
  userId: string,
  range: BillingMonthRange,
): Promise<StudentMonthlyStatement> {
  const rows = await prisma.booking.findMany({
    where: {
      userId,
      offering: {
        service: {
          serviceDate: {
            gte: range.startDate,
            lte: range.endDate,
          },
        },
      },
    },
    include: {
      offering: {
        include: {
          service: { select: { serviceDate: true, meal: true, cutoffAt: true } },
          menuItem: { select: { name: true, included: true, priceRupees: true } },
        },
      },
    },
    orderBy: [
      { offering: { service: { serviceDate: "desc" } } },
      { offering: { service: { meal: "asc" } } },
      { createdAt: "desc" },
    ],
  });

  return buildStudentMonthlyStatement(userId, range, rows.map(mapPrismaBooking));
}

export async function getSecretaryMonthlyBillingSummary(
  range: BillingMonthRange,
): Promise<SecretaryMonthlyBillingSummary> {
  const rows = await prisma.booking.findMany({
    where: {
      offering: {
        service: {
          serviceDate: {
            gte: range.startDate,
            lte: range.endDate,
          },
        },
      },
    },
    include: {
      user: { select: { name: true, email: true } },
      offering: {
        include: {
          service: { select: { serviceDate: true, meal: true, cutoffAt: true } },
          menuItem: { select: { name: true, included: true, priceRupees: true } },
        },
      },
    },
    orderBy: [{ offering: { service: { serviceDate: "desc" } } }],
  });

  return buildSecretaryMonthlyBillingSummary(range, rows.map(mapPrismaBooking));
}

export function formatStudentBillingCsv(statement: StudentMonthlyStatement): string {
  const headers = [
    "Date",
    "Meal",
    "Dish",
    "Plates",
    "Unit Price (INR)",
    "Status",
    "Classification",
    "Billed (INR)",
    "Pending (INR)",
  ];
  const rows = statement.items.map((item) => [
    item.serviceDate,
    item.meal,
    item.dishName,
    item.count,
    item.unitPriceRupees,
    item.status,
    item.classification,
    item.billedRupees,
    item.pendingRupees,
  ]);
  return buildCSV(headers, rows);
}

export function formatSecretaryBillingCsv(
  summary: SecretaryMonthlyBillingSummary,
): string {
  const headers = [
    "Student",
    "Email",
    "Served Plates",
    "No-Show Plates",
    "Post-Cutoff Cancels",
    "Waived Pre-Cutoff Cancels",
    "Finalized Extra Charges (INR)",
    "Pending Projected Charges (INR)",
  ];
  const rows = summary.rows.map((row) => [
    row.name,
    row.email,
    row.servedCount,
    row.noShowCount,
    row.postCutoffCancelCount,
    row.waivedCount,
    row.finalizedTotalRupees,
    row.pendingTotalRupees,
  ]);
  return buildCSV(headers, rows);
}
