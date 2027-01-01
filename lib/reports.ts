import { BookingStatus } from "@prisma/client";
import { prisma } from "./db";
import { calculateOfferingWastageMetrics } from "./prep";
import { getISTServiceDate } from "./service-date";

export type MealConsumptionRow = {
  date: string;
  meal: string;
  dishName: string;
  included: boolean;
  priceRupees: number | null;
  quantityTotal: number;
  quantityLeft: number;
  totalCooked: number;
  served: number;
  noShow: number;
  cancelledPreCutoff: number;
  cancelledPostCutoff: number;
  wastageCount: number;
  wastagePercent: number;
};

export type ExtraRevenueRow = {
  date: string;
  meal: string;
  dishName: string;
  priceRupees: number;
  totalSold: number;
  servedCount: number;
  noShowCount: number;
  totalRevenueRupees: number;
  servedRevenueRupees: number;
  noShowRevenueRupees: number;
};

export function toInputDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseReportDate(
  val: string | null | undefined,
  fallback: Date,
): Date {
  if (!val) return fallback;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val.trim());
  if (!match) return fallback;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    isNaN(date.getTime()) ||
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return fallback;
  }
  return date;
}

export function getDefaultReportRange(now: Date = new Date()): {
  startDate: Date;
  endDate: Date;
} {
  return {
    startDate: getISTServiceDate(now, -7),
    endDate: getISTServiceDate(now, 1),
  };
}

export function calculateConsumptionMetrics(
  bookings: { count: number; status: BookingStatus }[],
  quantityTotal: number,
  quantityLeft: number,
) {
  const {
    bookedCount: booked,
    servedCount: served,
    noShowCount: noShow,
    restockedCount: cancelledPreCutoff,
    cancelledAfterCutoffCount: cancelledPostCutoff,
    finalCookCount: totalCooked,
    wastageCount,
  } = calculateOfferingWastageMetrics(bookings, quantityTotal, quantityLeft);

  const wastagePercent =
    totalCooked > 0 ? Math.round((wastageCount / totalCooked) * 100) : 0;

  return {
    booked,
    served,
    noShow,
    cancelledPreCutoff,
    cancelledPostCutoff,
    totalCooked,
    wastageCount,
    wastagePercent,
  };
}

export function calculateRevenueMetrics(
  bookings: { count: number; status: BookingStatus }[],
  quantityTotal: number,
  quantityLeft: number,
  priceRupees: number,
) {
  const {
    servedCount,
    noShowCount,
    finalCookCount: totalSold,
    cancelledAfterCutoffCount: postCutoffCancelledCount,
  } = calculateOfferingWastageMetrics(bookings, quantityTotal, quantityLeft);

  const totalRevenueRupees = totalSold * priceRupees;
  const servedRevenueRupees = servedCount * priceRupees;
  const noShowRevenueRupees = (noShowCount + postCutoffCancelledCount) * priceRupees;

  return {
    totalSold,
    servedCount,
    noShowCount,
    totalRevenueRupees,
    servedRevenueRupees,
    noShowRevenueRupees,
  };
}

export function escapeCSVField(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  // Neutralize spreadsheet formula injection (CSV injection), including leading whitespace
  const str = /^[=+\-@\t\r]/.test(raw) || /^\s+[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCSV(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const headerLine = headers.map(escapeCSVField).join(",");
  const dataLines = rows.map((row) => row.map(escapeCSVField).join(","));
  return [headerLine, ...dataLines].join("\n");
}

export async function getMealConsumptionReport(
  startDate: Date,
  endDate: Date
): Promise<{ rows: MealConsumptionRow[]; totals: { cooked: number; served: number; wasted: number } }> {
  const offerings = await prisma.offering.findMany({
    where: {
      service: {
        published: true,
        serviceDate: {
          gte: startDate,
          lte: endDate,
        },
      },
    },
    include: {
      menuItem: { select: { name: true, included: true, priceRupees: true } },
      service: { select: { meal: true, serviceDate: true } },
      bookings: {
        select: {
          count: true,
          status: true,
        },
      },
    },
    orderBy: [
      { service: { serviceDate: "desc" } },
      { service: { meal: "asc" } },
      { menuItem: { name: "asc" } },
    ],
  });

  let totalCookedAll = 0;
  let totalServedAll = 0;
  let totalWastedAll = 0;

  const rows: MealConsumptionRow[] = offerings.map((offering) => {
    const metrics = calculateConsumptionMetrics(
      offering.bookings,
      offering.quantityTotal,
      offering.quantityLeft,
    );

    totalCookedAll += metrics.totalCooked;
    totalServedAll += metrics.served;
    totalWastedAll += metrics.wastageCount;

    return {
      date: toInputDate(offering.service.serviceDate),
      meal: offering.service.meal,
      dishName: offering.menuItem.name,
      included: offering.menuItem.included,
      priceRupees: offering.menuItem.priceRupees,
      quantityTotal: offering.quantityTotal,
      quantityLeft: offering.quantityLeft,
      ...metrics,
    };
  });

  return {
    rows,
    totals: {
      cooked: totalCookedAll,
      served: totalServedAll,
      wasted: totalWastedAll,
    },
  };
}

export async function getExtraRevenueReport(
  startDate: Date,
  endDate: Date
): Promise<{ rows: ExtraRevenueRow[]; totalRevenue: number }> {
  const offerings = await prisma.offering.findMany({
    where: {
      menuItem: { included: false, priceRupees: { not: null } },
      service: {
        published: true,
        serviceDate: {
          gte: startDate,
          lte: endDate,
        },
      },
    },
    include: {
      menuItem: { select: { name: true, priceRupees: true } },
      service: { select: { meal: true, serviceDate: true } },
      bookings: {
        select: {
          count: true,
          status: true,
        },
      },
    },
    orderBy: [
      { service: { serviceDate: "desc" } },
      { service: { meal: "asc" } },
      { menuItem: { name: "asc" } },
    ],
  });

  let overallRevenue = 0;

  const rows: ExtraRevenueRow[] = [];

  for (const offering of offerings) {
    const price = offering.menuItem.priceRupees ?? 0;
    const metrics = calculateRevenueMetrics(
      offering.bookings,
      offering.quantityTotal,
      offering.quantityLeft,
      price,
    );

    overallRevenue += metrics.totalRevenueRupees;

    rows.push({
      date: toInputDate(offering.service.serviceDate),
      meal: offering.service.meal,
      dishName: offering.menuItem.name,
      priceRupees: price,
      ...metrics,
    });
  }

  return {
    rows,
    totalRevenue: overallRevenue,
  };
}
