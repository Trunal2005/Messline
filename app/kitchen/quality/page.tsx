import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Role } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { getDishQualityTrends, parseQualityWindow } from "@/lib/reviews";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dish Quality Trends | Messline",
};

export default async function KitchenQualityPage({
  searchParams,
}: {
  searchParams?: { days?: string };
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== Role.KITCHEN) redirect("/");

  const windowDays = parseQualityWindow(searchParams?.days);
  const rows = await getDishQualityTrends(windowDays);
  const attentionCount = rows.filter((r) => r.needsAttention).length;

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Dish Quality Trends</h1>
          <p className="mt-1 text-sm text-neutral-600">
            Ratings, verified-diner share, and complaints over the last {windowDays} days (IST).
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {([30, 60, 90] as const).map((days) => (
            <Link
              key={days}
              href={`/kitchen/quality?days=${days}`}
              className={`rounded-full border px-3 py-1 ${
                windowDays === days
                  ? "border-neutral-900 bg-neutral-900 text-white"
                  : "border-neutral-300 text-neutral-700 hover:bg-neutral-50"
              }`}
            >
              {days}d
            </Link>
          ))}
        </div>
      </div>

      {attentionCount > 0 && (
        <p className="mt-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {attentionCount} dish(es) flagged for attention (avg &lt; 3.0, ≥ 2 complaints, or rating drop ≥ 0.5).
        </p>
      )}

      <section className="mt-6 overflow-hidden rounded-lg border border-neutral-200 bg-white">
        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-neutral-500">
            No menu items found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="px-4 py-2">Dish</th>
                  <th className="px-4 py-2">Avg Stars</th>
                  <th className="px-4 py-2">Delta</th>
                  <th className="px-4 py-2">Reviews</th>
                  <th className="px-4 py-2">Verified %</th>
                  <th className="px-4 py-2">Complaints</th>
                  <th className="px-4 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {rows.map((row) => (
                  <tr key={row.menuItemId}>
                    <td className="px-4 py-2.5 font-medium text-neutral-900">
                      <Link href={`/dishes/${row.menuItemId}`} className="hover:underline">
                        {row.name}
                      </Link>
                      {!row.active && (
                        <span className="ml-1 text-xs text-neutral-400">(archived)</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {row.averageStars !== null ? row.averageStars.toFixed(2) : "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      {row.ratingDelta !== null ? (
                        <span
                          className={
                            row.ratingDelta < 0
                              ? "text-red-700"
                              : row.ratingDelta > 0
                                ? "text-emerald-700"
                                : "text-neutral-500"
                          }
                        >
                          {row.ratingDelta > 0 ? `+${row.ratingDelta}` : row.ratingDelta}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-2.5">{row.reviewCount}</td>
                    <td className="px-4 py-2.5">
                      {row.reviewCount > 0 ? `${row.verifiedPercent}%` : "—"}
                    </td>
                    <td className="px-4 py-2.5">{row.complaintCount}</td>
                    <td className="px-4 py-2.5">
                      {row.needsAttention ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs text-amber-800">
                          Attention
                        </span>
                      ) : (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                          Healthy
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
