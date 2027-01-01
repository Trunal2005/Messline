import { BookingStatus, Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./db";
import { getISTServiceDate } from "./service-date";

export const REVIEW_PAGE_SIZE = 20;

export type ReviewSort = "newest" | "highest" | "lowest";

export const reviewSubmissionSchema = z.object({
  dishId: z.string().min(1),
  stars: z.preprocess((val) => {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (/^-?\d+$/.test(trimmed)) {
        return parseInt(trimmed, 10);
      }
    }
    return val;
  }, z.number().int().min(1).max(5)),
  body: z
    .string()
    .max(500, "Review comment cannot exceed 500 characters.")
    .optional()
    .transform((val) => {
      if (!val) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    }),
});

export const moderationActionSchema = z
  .object({
    reviewId: z.string().min(1),
    hidden: z.boolean(),
    reason: z
      .string()
      .trim()
      .max(300, "Moderation reason cannot exceed 300 characters.")
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.hidden && (!data.reason || data.reason.length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "Please provide a reason (at least 5 characters) when hiding a review.",
      });
    }
  });

export function parseReviewSort(raw: string | undefined | null): ReviewSort {
  if (raw === "highest" || raw === "lowest" || raw === "newest") return raw;
  return "newest";
}

export function clampReviewPage(raw: string | undefined | null, totalPages: number): number {
  const maxPage = Math.max(1, totalPages);
  if (!raw || !/^\d+$/.test(raw.trim())) return 1;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(maxPage, parsed);
}

export function getReviewOrderBy(sort: ReviewSort): Prisma.ReviewOrderByWithRelationInput[] {
  switch (sort) {
    case "highest":
      return [{ stars: "desc" }, { createdAt: "desc" }];
    case "lowest":
      return [{ stars: "asc" }, { createdAt: "desc" }];
    case "newest":
    default:
      return [{ createdAt: "desc" }];
  }
}

export function parseQualityWindow(raw: string | undefined | null): 30 | 60 | 90 {
  if (raw === "60") return 60;
  if (raw === "90") return 90;
  return 30;
}

export async function isVerifiedDiner(userId: string, menuItemId: string): Promise<boolean> {
  const served = await prisma.booking.findFirst({
    where: {
      userId,
      status: BookingStatus.SERVED,
      offering: { menuItemId },
    },
    select: { id: true },
  });
  return served !== null;
}

export type ModerationResult =
  | { ok: true; menuItemId: string }
  | { ok: false; error: string };

export async function moderateReview(
  actor: { id: string; role: Role } | null,
  input: unknown,
): Promise<ModerationResult> {
  if (!actor || actor.role !== Role.SECRETARY) {
    return { ok: false, error: "Unauthorized: only the secretary can moderate reviews." };
  }

  const parsed = moderationActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid moderation input." };
  }

  const existing = await prisma.review.findUnique({
    where: { id: parsed.data.reviewId },
    select: { id: true, menuItemId: true },
  });
  if (!existing) {
    return { ok: false, error: "Review not found." };
  }

  await prisma.review.update({
    where: { id: parsed.data.reviewId },
    data: parsed.data.hidden
      ? {
          hidden: true,
          hiddenReason: parsed.data.reason ?? null,
          hiddenById: actor.id,
          hiddenAt: new Date(),
        }
      : {
          hidden: false,
          hiddenReason: null,
          hiddenById: null,
          hiddenAt: null,
        },
  });

  return { ok: true, menuItemId: existing.menuItemId };
}

export type QualityReviewInput = {
  menuItemId: string;
  stars: number;
  verifiedDiner: boolean;
  hidden: boolean;
  createdAt: Date;
};

export type QualityComplaintInput = {
  menuItemId: string;
  createdAt: Date;
};

export type DishQualityTrendRow = {
  menuItemId: string;
  name: string;
  active: boolean;
  averageStars: number | null;
  previousAverageStars: number | null;
  ratingDelta: number | null;
  reviewCount: number;
  verifiedPercent: number;
  complaintCount: number;
  needsAttention: boolean;
};

export function computeDishQualityTrends(
  dishes: { id: string; name: string; active: boolean }[],
  reviews: QualityReviewInput[],
  complaints: QualityComplaintInput[],
  windowDays: 30 | 60 | 90,
  now: Date = new Date(),
): DishQualityTrendRow[] {
  const todayIst = getISTServiceDate(now);
  const currentStartMs = todayIst.getTime() - windowDays * 86400000;
  const previousStartMs = currentStartMs - windowDays * 86400000;

  const rows: DishQualityTrendRow[] = dishes.map((dish) => {
    const currentReviews = reviews.filter(
      (r) =>
        r.menuItemId === dish.id &&
        !r.hidden &&
        r.createdAt.getTime() >= currentStartMs,
    );
    const previousReviews = reviews.filter(
      (r) =>
        r.menuItemId === dish.id &&
        !r.hidden &&
        r.createdAt.getTime() >= previousStartMs &&
        r.createdAt.getTime() < currentStartMs,
    );
    const currentComplaints = complaints.filter(
      (c) => c.menuItemId === dish.id && c.createdAt.getTime() >= currentStartMs,
    );

    const reviewCount = currentReviews.length;
    const averageStars =
      reviewCount > 0
        ? currentReviews.reduce((sum, r) => sum + r.stars, 0) / reviewCount
        : null;
    const previousAverageStars =
      previousReviews.length > 0
        ? previousReviews.reduce((sum, r) => sum + r.stars, 0) / previousReviews.length
        : null;
    const ratingDelta =
      averageStars !== null && previousAverageStars !== null
        ? Number((averageStars - previousAverageStars).toFixed(2))
        : null;
    const verifiedCount = currentReviews.filter((r) => r.verifiedDiner).length;
    const verifiedPercent =
      reviewCount > 0 ? Math.round((verifiedCount / reviewCount) * 100) : 0;
    const complaintCount = currentComplaints.length;

    const needsAttention =
      (averageStars !== null && averageStars < 3.0) ||
      complaintCount >= 2 ||
      (ratingDelta !== null && ratingDelta <= -0.5);

    return {
      menuItemId: dish.id,
      name: dish.name,
      active: dish.active,
      averageStars: averageStars !== null ? Number(averageStars.toFixed(2)) : null,
      previousAverageStars:
        previousAverageStars !== null ? Number(previousAverageStars.toFixed(2)) : null,
      ratingDelta,
      reviewCount,
      verifiedPercent,
      complaintCount,
      needsAttention,
    };
  });

  return rows.sort((a, b) => {
    if (a.needsAttention !== b.needsAttention) return a.needsAttention ? -1 : 1;
    if (b.complaintCount !== a.complaintCount) return b.complaintCount - a.complaintCount;
    const aAvg = a.averageStars ?? 6;
    const bAvg = b.averageStars ?? 6;
    return aAvg - bAvg || a.name.localeCompare(b.name);
  });
}

export async function getDishQualityTrends(
  windowDays: 30 | 60 | 90,
  now: Date = new Date(),
): Promise<DishQualityTrendRow[]> {
  const todayIst = getISTServiceDate(now);
  const previousStart = new Date(todayIst.getTime() - windowDays * 2 * 86400000);
  const currentStart = new Date(todayIst.getTime() - windowDays * 86400000);

  const [dishes, reviews, complaints] = await Promise.all([
    prisma.menuItem.findMany({
      select: { id: true, name: true, active: true },
      orderBy: { name: "asc" },
    }),
    prisma.review.findMany({
      where: { createdAt: { gte: previousStart } },
      select: {
        menuItemId: true,
        stars: true,
        verifiedDiner: true,
        hidden: true,
        createdAt: true,
      },
    }),
    prisma.complaint.findMany({
      where: { createdAt: { gte: currentStart } },
      select: { menuItemId: true, createdAt: true },
    }),
  ]);

  return computeDishQualityTrends(dishes, reviews, complaints, windowDays, now);
}
