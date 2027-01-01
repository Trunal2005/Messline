import type { Metadata } from "next";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Role } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { moderateReview } from "@/lib/reviews";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Review Moderation | Messline",
};

async function moderateAction(formData: FormData) {
  "use server";
  const user = await getCurrentUser();
  if (!user || user.role !== Role.SECRETARY) redirect("/");

  const reviewId = String(formData.get("reviewId") ?? "");
  const hidden = formData.get("intent") === "hide";
  const reason = String(formData.get("reason") ?? "");

  const result = await moderateReview(user, { reviewId, hidden, reason });
  if (!result.ok) {
    redirect(`/secretary/reviews?error=${encodeURIComponent(result.error)}`);
  }

  revalidatePath("/secretary/reviews");
  revalidatePath("/kitchen/quality");
  revalidatePath(`/dishes/${result.menuItemId}`);
  revalidatePath("/");
  redirect("/secretary/reviews?saved=1");
}

export default async function SecretaryReviewsPage({
  searchParams,
}: {
  searchParams?: { error?: string; saved?: string };
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== Role.SECRETARY) redirect("/");

  const reviews = await prisma.review.findMany({
    select: {
      id: true,
      stars: true,
      body: true,
      verifiedDiner: true,
      hidden: true,
      hiddenReason: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
      menuItem: { select: { id: true, name: true } },
    },
    orderBy: [{ hidden: "desc" }, { createdAt: "desc" }],
    take: 100,
  });

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="text-2xl font-semibold">Review Moderation</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Soft-hide abusive or off-topic comments with a reason. Underlying records stay audited.
      </p>

      {searchParams?.error && (
        <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchParams.error}
        </p>
      )}
      {searchParams?.saved === "1" && (
        <p role="status" className="mt-4 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          Moderation decision saved.
        </p>
      )}

      <section className="mt-6 space-y-4">
        {reviews.length === 0 ? (
          <p className="rounded-lg border border-neutral-200 bg-white px-4 py-8 text-center text-sm text-neutral-500">
            No reviews submitted yet.
          </p>
        ) : (
          reviews.map((rev) => (
            <article
              key={rev.id}
              className="rounded-lg border border-neutral-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/dishes/${rev.menuItem.id}`}
                    className="font-semibold text-neutral-900 underline"
                  >
                    {rev.menuItem.name}
                  </Link>
                  <span className="text-neutral-600">· {rev.stars}/5 stars</span>
                  {rev.verifiedDiner && (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                      Verified diner
                    </span>
                  )}
                  {rev.hidden && (
                    <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs text-red-700">
                      Hidden
                    </span>
                  )}
                </div>
                <span className="text-xs text-neutral-500">
                  {rev.user.name} ({rev.user.email})
                </span>
              </div>

              {rev.body ? (
                <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-700">
                  {rev.body}
                </p>
              ) : (
                <p className="mt-2 text-xs italic text-neutral-400">No comment text.</p>
              )}

              {rev.hidden && rev.hiddenReason && (
                <p className="mt-2 text-xs text-red-700">
                  Hidden reason: {rev.hiddenReason}
                </p>
              )}

              <form action={moderateAction} className="mt-3 flex flex-wrap items-center gap-2">
                <input type="hidden" name="reviewId" value={rev.id} />
                {rev.hidden ? (
                  <button
                    type="submit"
                    name="intent"
                    value="restore"
                    className="rounded border border-neutral-300 px-3 py-1 text-xs text-neutral-800 hover:bg-neutral-50"
                  >
                    Restore review
                  </button>
                ) : (
                  <>
                    <input
                      type="text"
                      name="reason"
                      placeholder="Reason to hide (min 5 chars)"
                      minLength={5}
                      maxLength={300}
                      required
                      className="min-w-[220px] flex-1 rounded border border-neutral-300 px-2.5 py-1 text-xs"
                    />
                    <button
                      type="submit"
                      name="intent"
                      value="hide"
                      className="rounded bg-red-700 px-3 py-1 text-xs text-white hover:bg-red-800"
                    >
                      Hide comment
                    </button>
                  </>
                )}
              </form>
            </article>
          ))
        )}
      </section>
    </main>
  );
}
