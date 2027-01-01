import { Meal } from "@prisma/client";
import {
  calculatePrepReport,
  type PrepService,
} from "./prep";

export const PREP_FORECAST_HISTORY_DAYS = 90;

export function getPrepForecastHistoryStartDate(serviceDate: Date): Date {
  const startDate = new Date(serviceDate);
  startDate.setUTCDate(startDate.getUTCDate() - PREP_FORECAST_HISTORY_DAYS);
  return startDate;
}

export function calculateHistoricalNoShowRate(
  historicalServices: readonly PrepService[],
  meal: Meal,
  serviceDate: Date,
): number | null {
  const historyStart = getPrepForecastHistoryStartDate(serviceDate).getTime();
  const targetDate = serviceDate.getTime();
  const targetWeekday = serviceDate.getUTCDay();
  let servedCount = 0;
  let noShowCount = 0;

  for (const service of historicalServices) {
    const historicalDate = service.serviceDate.getTime();
    if (
      service.meal !== meal ||
      service.serviceDate.getUTCDay() !== targetWeekday ||
      historicalDate < historyStart ||
      historicalDate >= targetDate
    ) {
      continue;
    }

    const report = calculatePrepReport(service, serviceDate);
    if (report.reconciliationStatus !== "COMPLETED") continue;

    for (const offering of report.offerings) {
      servedCount += offering.servedCount;
      noShowCount += offering.noShowCount;
    }
  }

  const resolvedCount = servedCount + noShowCount;
  return resolvedCount > 0 ? noShowCount / resolvedCount : null;
}

export function calculateExpectedPlates(
  currentBookedCount: number,
  historicalNoShowRate: number | null,
): number {
  if (historicalNoShowRate === null) return currentBookedCount;
  return Math.round(currentBookedCount * (1 - historicalNoShowRate));
}
