import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Role } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import {
  getSecretaryMonthlyBillingSummary,
  parseBillingMonth,
} from "@/lib/billing";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Student Extra-Dish Billing | Messline",
};

export default async function SecretaryBillingPage({
  searchParams,
}: {
  searchParams?: { month?: string };
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== Role.SECRETARY) redirect("/");

  const range = parseBillingMonth(searchParams?.month);
  const summary = await getSecretaryMonthlyBillingSummary(range);

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Monthly Extra-Dish Billing</h1>
          <p className="mt-1 text-sm text-neutral-600">
            Per-student reconciliation for {range.label} (IST).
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
          View month
        </button>
      </form>

      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Total Finalized Extra Charges
          </p>
          <p className="mt-1 text-2xl font-semibold text-neutral-900">
            ₹{summary.totalFinalizedRupees}
          </p>
        </div>
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Total Open / Projected
          </p>
          <p className="mt-1 text-2xl font-semibold text-blue-700">
            ₹{summary.totalPendingRupees}
          </p>
        </div>
      </section>

      <section className="mt-8 overflow-hidden rounded-lg border border-neutral-200 bg-white">
        {summary.rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-neutral-500">
            No extra-dish activity recorded for {range.label}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="px-4 py-2">Student</th>
                  <th className="px-4 py-2">Served</th>
                  <th className="px-4 py-2">No-show</th>
                  <th className="px-4 py-2">Late Cancel</th>
                  <th className="px-4 py-2">Waived</th>
                  <th className="px-4 py-2 text-right">Finalized</th>
                  <th className="px-4 py-2 text-right">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {summary.rows.map((row) => (
                  <tr key={row.userId}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-neutral-900">{row.name}</div>
                      <div className="text-xs text-neutral-500">{row.email}</div>
                    </td>
                    <td className="px-4 py-2.5">{row.servedCount}</td>
                    <td className="px-4 py-2.5">{row.noShowCount}</td>
                    <td className="px-4 py-2.5">{row.postCutoffCancelCount}</td>
                    <td className="px-4 py-2.5">{row.waivedCount}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium">
                      ₹{row.finalizedTotalRupees}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right text-blue-700">
                      ₹{row.pendingTotalRupees}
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
