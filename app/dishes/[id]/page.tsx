import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import {
  REVIEW_PAGE_SIZE,
  clampReviewPage,
  getReviewOrderBy,
  isVerifiedDiner,
  parseReviewSort,
  reviewSubmissionSchema,
} from "@/lib/reviews";

export const dynamic = "force-dynamic";

type Rating = { average: number; count: number };

function starString(average: number) {
  const filled = Math.round(average);
  return "★".repeat(filled) + "☆".repeat(5 - filled);
}

function ratingLabel(rating: Rating | undefined) {
  if (!rating || rating.count === 0) return "no reviews";
  return `${rating.average.toFixed(1)} (${rating.count})`;
}

function formatDate(d: Date) {
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

async function rateDish(formData: FormData) {
  "use server";

  const currentUser = await getCurrentUser();
  if (!currentUser || currentUser.role !== "STUDENT") {
    throw new Error("Unauthorized: Only signed-in students can rate dishes.");
  }

  const parsed = reviewSubmissionSchema.safeParse({
    dishId: formData.get("dishId"),
    stars: formData.get("stars"),
    body: formData.get("body") ?? undefined,
  });

  if (!parsed.success) {
    throw new Error("Invalid rating: stars must be an integer from 1 to 5.");
  }

  const currentDish = await prisma.menuItem.findUnique({
    where: { id: parsed.data.dishId },
    select: { id: true, active: true },
  });

  if (!currentDish || !currentDish.active) {
    notFound();
  }

  const verifiedDiner = await isVerifiedDiner(currentUser.id, currentDish.id);

  await prisma.review.upsert({
    where: {
      userId_menuItemId: {
        userId: currentUser.id,
        menuItemId: currentDish.id,
      },
    },
    update: {
      stars: parsed.data.stars,
      body: parsed.data.body,
      verifiedDiner,
    },
    create: {
      userId: currentUser.id,
      menuItemId: currentDish.id,
      stars: parsed.data.stars,
      body: parsed.data.body,
      verifiedDiner,
    },
  });

  revalidatePath(`/dishes/${currentDish.id}`);
  revalidatePath("/");
  revalidatePath("/kitchen/quality");
  redirect(`/dishes/${currentDish.id}?saved=1`);
}

export async function generateMetadata({
  params,
}: {
  params: { id: string };
}): Promise<Metadata> {
  const dish = await prisma.menuItem.findUnique({
    where: { id: params.id },
    select: { name: true, active: true },
  });

  if (!dish || !dish.active) {
    notFound();
  }

  return {
    title: `${dish.name} | Messline`,
  };
}

export default async function DishPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { saved?: string; sort?: string; page?: string };
}) {
  const dish = await prisma.menuItem.findUnique({
    where: { id: params.id },
  });

  if (!dish || !dish.active) {
    notFound();
  }

  const sort = parseReviewSort(searchParams?.sort);

  const ratingAgg = await prisma.review.aggregate({
    where: { menuItemId: dish.id, hidden: false },
    _avg: { stars: true },
    _count: { stars: true },
  });

  const rating: Rating | undefined =
    ratingAgg._count.stars > 0 && ratingAgg._avg.stars != null
      ? { average: ratingAgg._avg.stars, count: ratingAgg._count.stars }
      : undefined;

  const user = await getCurrentUser();
  const isStudent = user?.role === "STUDENT";
  const canSeeHidden = user?.role === "SECRETARY";

  const existingReview = isStudent
    ? await prisma.review.findUnique({
        where: {
          userId_menuItemId: {
            userId: user.id,
            menuItemId: dish.id,
          },
        },
      })
    : null;

  const verifiedForCurrentStudent = isStudent
    ? await isVerifiedDiner(user.id, dish.id)
    : false;

  const reviewWhere = canSeeHidden
    ? { menuItemId: dish.id }
    : { menuItemId: dish.id, hidden: false };
  const totalReviews = await prisma.review.count({ where: reviewWhere });
  const totalPages = Math.max(1, Math.ceil(totalReviews / REVIEW_PAGE_SIZE));
  const currentPage = clampReviewPage(searchParams?.page, totalPages);

  const reviews = await prisma.review.findMany({
    where: reviewWhere,
    select: {
      id: true,
      stars: true,
      body: true,
      verifiedDiner: true,
      hidden: true,
      hiddenReason: true,
      createdAt: true,
      user: { select: { name: true } },
    },
    orderBy: getReviewOrderBy(sort),
    skip: (currentPage - 1) * REVIEW_PAGE_SIZE,
    take: REVIEW_PAGE_SIZE,
  });

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <p className="mb-6 text-sm">
        <Link href="/" className="underline">
          Back to home
        </Link>
      </p>

      <h1 className="text-2xl font-semibold">{dish.name}</h1>
      <p className="mt-2 text-sm leading-6 text-neutral-700">
        {dish.description}
      </p>

      <div className="mt-4 space-y-2 text-sm">
        <p>
          <span className="font-medium text-neutral-900">Ingredients:</span>{" "}
          <span className="text-neutral-700">{dish.ingredients}</span>
        </p>
        <p>
          <span className="font-medium text-neutral-900">Rating:</span>{" "}
          {rating ? (
            <>
              <span aria-hidden="true" className="text-amber-500">
                {starString(rating.average)}
              </span>{" "}
              <span className="text-neutral-700">{ratingLabel(rating)}</span>
            </>
          ) : (
            <span className="text-neutral-700">no reviews</span>
          )}
        </p>
      </div>

      {searchParams?.saved === "1" && (
        <p role="status" className="mt-4 text-sm font-medium">
          Saved.
        </p>
      )}

      {isStudent && (
        <form
          action={rateDish}
          className="mt-8 border-t border-neutral-200 pt-6"
        >
          <input type="hidden" name="dishId" value={dish.id} />
          {!verifiedForCurrentStudent && (
            <p className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              You have not been marked as served for this dish yet. Your review will not carry the Verified diner badge.
            </p>
          )}
          {existingReview?.hidden && (
            <p className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              Your previous review was hidden by a moderator
              {existingReview.hiddenReason ? `: ${existingReview.hiddenReason}` : "."}
            </p>
          )}
          <fieldset>
            <legend className="text-sm font-medium text-neutral-900">
              Rate this dish
            </legend>
            <div className="mt-3 flex items-center gap-4">
              {[1, 2, 3, 4, 5].map((star) => (
                <label
                  key={star}
                  htmlFor={`star-${star}`}
                  className="flex cursor-pointer items-center gap-1.5 text-sm"
                >
                  <input
                    id={`star-${star}`}
                    type="radio"
                    name="stars"
                    value={star}
                    defaultChecked={existingReview?.stars === star}
                    required
                  />
                  <span>
                    {star} {star === 1 ? "star" : "stars"}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="mt-4">
            <label
              htmlFor="review-body"
              className="block text-sm font-medium text-neutral-900"
            >
              Comment (optional)
            </label>
            <textarea
              id="review-body"
              name="body"
              rows={3}
              maxLength={500}
              defaultValue={existingReview?.body ?? ""}
              placeholder="Add a comment (optional)..."
              className="mt-1 block w-full rounded border border-neutral-300 px-3 py-2 text-sm text-neutral-900 shadow-sm placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            className="mt-4 rounded bg-neutral-900 px-4 py-2 text-sm text-white hover:bg-neutral-800"
          >
            {existingReview ? "Update rating" : "Submit rating"}
          </button>
        </form>
      )}

      <section className="mt-10 border-t border-neutral-200 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-neutral-900">
            Reviews ({totalReviews})
          </h2>
          <div className="flex items-center gap-2 text-xs">
            {(["newest", "highest", "lowest"] as const).map((option) => (
              <Link
                key={option}
                href={`/dishes/${dish.id}?sort=${option}&page=1`}
                className={`rounded-full border px-2.5 py-1 ${
                  sort === option
                    ? "border-neutral-900 bg-neutral-900 text-white"
                    : "border-neutral-300 text-neutral-700 hover:bg-neutral-50"
                }`}
              >
                {option === "newest"
                  ? "Newest"
                  : option === "highest"
                    ? "Highest rated"
                    : "Lowest rated"}
              </Link>
            ))}
          </div>
        </div>
        {reviews.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-500">No reviews yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-neutral-200">
            {reviews.map((rev) => (
              <li key={rev.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-neutral-900">
                      {rev.user.name}
                    </span>
                    {rev.verifiedDiner && (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                        Verified diner
                      </span>
                    )}
                    {rev.hidden && canSeeHidden && (
                      <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs text-red-700">
                        Hidden: {rev.hiddenReason ?? "moderated"}
                      </span>
                    )}
                  </div>
                  <span className="text-neutral-500">
                    {formatDate(rev.createdAt)}
                  </span>
                </div>
                <div className="mt-1 text-sm text-neutral-700">
                  <span className="font-medium">{rev.stars} / 5 stars</span>
                </div>
                {rev.body && (!rev.hidden || canSeeHidden) && (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-700">
                    {rev.body}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        {totalPages > 1 && (
          <div className="mt-6 flex items-center justify-between border-t border-neutral-200 pt-4 text-sm">
            <span className="text-neutral-600">
              Page {currentPage} of {totalPages}
            </span>
            <div className="flex gap-2">
              {currentPage > 1 && (
                <Link
                  href={`/dishes/${dish.id}?sort=${sort}&page=${currentPage - 1}`}
                  className="rounded border border-neutral-300 px-3 py-1 hover:bg-neutral-50"
                >
                  Previous
                </Link>
              )}
              {currentPage < totalPages && (
                <Link
                  href={`/dishes/${dish.id}?sort=${sort}&page=${currentPage + 1}`}
                  className="rounded border border-neutral-300 px-3 py-1 hover:bg-neutral-50"
                >
                  Next
                </Link>
              )}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
