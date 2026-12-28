"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Role } from "@prisma/client";
import { clearSession, getCurrentUser } from "@/lib/auth";
import { CorrectionError } from "@/lib/attendance-corrections";
import { bookPlates } from "@/lib/booking";
import { logger } from "@/lib/logger";
import { checkBookingRateLimit } from "@/lib/rate-limit";
import {
  AttendanceError,
  correctAttendance,
  bulkMarkNoShow,
  markNoShow,
  markServed,
} from "@/lib/attendance";

export async function signOut() {
  clearSession();
  redirect("/");
}

function safeRedirectUrl(rawUrl: unknown, params: Record<string, string>): string {
  const str = typeof rawUrl === "string" ? rawUrl.trim() : "/";
  let basePath = "/";
  const nextParams = new URLSearchParams();

  if (str && !str.includes("\\") && str.startsWith("/") && !str.startsWith("//")) {
    const qIdx = str.indexOf("?");
    const path = qIdx === -1 ? str : str.slice(0, qIdx);
    const queryString = qIdx === -1 ? "" : str.slice(qIdx + 1);

    if (path === "/" || path === "/schedule") {
      basePath = path;
      if (path === "/schedule" && queryString) {
        const rawWeek = new URLSearchParams(queryString).get("week");
        if (rawWeek !== null && /^-?\d+$/.test(rawWeek)) {
          const weekInt = Math.max(-12, Math.min(12, Number.parseInt(rawWeek, 10)));
          nextParams.set("week", String(weekInt));
        }
      }
    }
  }

  for (const [key, val] of Object.entries(params)) {
    nextParams.set(key, val);
  }
  const query = nextParams.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export async function bookPlatesAction(formData: FormData) {
  const rawReturnUrl = formData.get("returnUrl");
  const user = await getCurrentUser();
  if (!user || user.role !== Role.STUDENT) {
    redirect(safeRedirectUrl(rawReturnUrl, { error: "NOT_STUDENT" }));
  }

  const offeringId = String(formData.get("offeringId") ?? "");
  const count = Number(formData.get("count"));

  const rateLimit = checkBookingRateLimit(user.id);
  if (!rateLimit.allowed) {
    redirect(safeRedirectUrl(rawReturnUrl, { error: "RATE_LIMITED" }));
  }

  const result = await bookPlates(user.id, offeringId, count);

  revalidatePath("/");
  revalidatePath("/schedule");

  if (!result.ok) {
    logger.warn("booking.failed", {
      userId: user.id,
      role: user.role,
      meta: { offeringId, reason: result.reason },
    });
    redirect(safeRedirectUrl(rawReturnUrl, { error: result.reason }));
  }

  logger.info("booking.succeeded", {
    userId: user.id,
    role: user.role,
    meta: { offeringId, count },
  });
  redirect(safeRedirectUrl(rawReturnUrl, { booked: "1" }));
}

export type AttendanceActionResult =
  | { ok: true }
  | { ok: false; error: string };

export async function markServedAction(
  bookingId: string
): Promise<AttendanceActionResult> {
  const user = await getCurrentUser();
  if (!user || user.role !== Role.KITCHEN) {
    return { ok: false, error: "Unauthorized" };
  }

  if (typeof bookingId !== "string" || !bookingId.trim()) {
    return { ok: false, error: "Invalid booking ID" };
  }

  try {
    await markServed(bookingId.trim());
    revalidatePath("/kitchen/bookings");
    return { ok: true };
  } catch (err: unknown) {
    if (err instanceof AttendanceError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Failed to mark booking served. Please try again." };
  }
}

export async function markNoShowAction(
  bookingId: string
): Promise<AttendanceActionResult> {
  const user = await getCurrentUser();
  if (!user || user.role !== Role.KITCHEN) {
    return { ok: false, error: "Unauthorized" };
  }

  if (typeof bookingId !== "string" || !bookingId.trim()) {
    return { ok: false, error: "Invalid booking ID" };
  }

  try {
    await markNoShow(bookingId.trim());
    revalidatePath("/kitchen/bookings");
    return { ok: true };
  } catch (err: unknown) {
    if (err instanceof AttendanceError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Failed to mark booking as no-show. Please try again." };
  }
}

export type BulkReconcileResult =
  | { ok: true; count: number }
  | { ok: false; error: string };

export async function reconcileServiceAction(
  serviceId: string
): Promise<BulkReconcileResult> {
  const user = await getCurrentUser();
  if (!user || user.role !== Role.KITCHEN) {
    return { ok: false, error: "Unauthorized" };
  }

  if (typeof serviceId !== "string" || !serviceId.trim()) {
    return { ok: false, error: "Invalid service ID" };
  }

  try {
    const updatedCount = await bulkMarkNoShow(serviceId.trim());
    revalidatePath("/kitchen/bookings");
    return { ok: true, count: updatedCount };
  } catch (err: unknown) {
    if (err instanceof AttendanceError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Reconciliation failed. Please try again." };
  }
}

export async function correctAttendanceAction(input: unknown): Promise<AttendanceActionResult> {
  try {
    await correctAttendance(input);
    revalidatePath("/kitchen/bookings");
    revalidatePath("/bookings");
    revalidatePath("/kitchen/reports");
    return { ok: true };
  } catch (error) {
    if (error instanceof AttendanceError || error instanceof CorrectionError) return { ok: false, error: error.message };
    return { ok: false, error: "Correction failed. Refresh and review before retrying." };
  }
}
