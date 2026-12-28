import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Role } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { getStudentMonthlyStatement, parseBillingMonth } from "@/lib/billing";
import { mealLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Extra-Dish Billing | Messline",
};

const CLASSIFICATION_LABELS: Record<string, { label: string; className: string }> = {
  BILLABLE_SERVED: {
    label: "Served (Billed)",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  BILLABLE_NO_SHOW: {
    label: "No-show (Billed)",
    className: "bg-amber-50 text-amber-800 border-amber-200",
  },
  BILLABLE_POST_CUTOFF_CANCEL: {
    label: "Late cancel (Billed)",
    className: "bg-red-50 text-red-700 border-red-200",
  },
  WAIVED_PRE_CUTOFF_CANCEL: {
    label: "Cancelled before cutoff (Waived)",
    className: "bg-neutral-100 text-neutral-600 border-neutral-200",
  },
  PENDING_OPEN: {
    label: "Open (Projected)",
    className: "bg-blue-50 text-blue-700 border-blue-200",
  },
};

export default async function StudentBillingPage({
  searchParams,
}: {
  searchParams?: { month?: string };
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== Role.STUDENT) redirect("/");

  const range = parseBillingMonth(searchParams?.month);
  const statement = await getStudentMonthlyStatement(user.id, range);

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Extra-Dish Billing</h1>
          <p className="mt-1 text-sm text-neutral-600">
            Monthly statement for {range.label} (IST). Included mess plan meals are ₹0.
          </p>
        </div>
        <Link
          href={`/api/billing/export?month=${encodeURIComponent(range.monthKey)}`}
          className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm text-neutral-800 hover:bg-neutral-50"
        >
          Export CSV
        </Link>
      </div>

      <form method="get" className="mt-6 flex flex-wrap items-end gap-3 rounded-lg border border-neutral-200 bg-white p-4">
        <label className="text-sm text-neutral-700">
          Month
          <input
            type="month"
            name="month"
            defaultValue={range.monthKey}
            className="mt-1 block rounded border border-neutral-300 px-3 py-1.5 text-sm"
          />
        </label>
        <button
          type="submit"
          className="rounded bg-neutral-900 px-4 py-1.5 text-sm text-white hover:bg-neutral-800"
        >
          View statement
        </button>
      </form>

      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Finalized Charges
          </p>
          <p className="mt-1 text-2xl font-semibold text-neutral-900">
            ₹{statement.finalizedTotalRupees}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {statement.servedCount} served · {statement.noShowCount} no-show ·{" "}
            {statement.postCutoffCancelCount} late cancel
          </p>
        </div>
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Open / Projected
          </p>
          <p className="mt-1 text-2xl font-semibold text-blue-700">
            ₹{statement.pendingTotalRupees}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {statement.pendingCount} plate(s) still BOOKED
          </p>
        </div>
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Waived Pre-Cutoff
          </p>
          <p className="mt-1 text-2xl font-semibold text-neutral-700">
            {statement.waivedCount}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            plate(s) restocked at ₹0
          </p>
        </div>
      </section>

      <section className="mt-8 overflow-hidden rounded-lg border border-neutral-200 bg-white">
        <div className="border-b border-neutral-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-neutral-900">Itemized extra dishes</h2>
        </div>
        {statement.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-neutral-500">
            No extra-dish bookings recorded for {range.label}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Meal</th>
                  <th className="px-4 py-2">Dish</th>
                  <th className="px-4 py-2">Plates</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {statement.items.map((item) => {
                  const badge = CLASSIFICATION_LABELS[item.classification];
                  return (
                    <tr key={item.bookingId}>
                      <td className="whitespace-nowrap px-4 py-2.5">{item.serviceDate}</td>
                      <td className="px-4 py-2.5">{mealLabel(item.meal)}</td>
                      <td className="px-4 py-2.5">
                        {item.dishName}
                        <span className="ml-1 text-xs text-neutral-500">
                          (₹{item.unitPriceRupees}/ea)
                        </span>
                      </td>
                      <td className="px-4 py-2.5">{item.count}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-xs ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                        {item.classification === "PENDING_OPEN"
                          ? `₹${item.pendingRupees}*`
                          : `₹${item.billedRupees}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="mt-3 text-xs text-neutral-500">
        * Open bookings are projected charges until served, marked no-show, or cancelled after cutoff.
      </p>
    </main>
  );
}
