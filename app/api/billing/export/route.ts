import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import {
  formatSecretaryBillingCsv,
  formatStudentBillingCsv,
  getSecretaryMonthlyBillingSummary,
  getStudentMonthlyStatement,
  parseBillingMonth,
} from "@/lib/billing";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const range = parseBillingMonth(request.nextUrl.searchParams.get("month"));

  if (user.role === Role.STUDENT) {
    const statement = await getStudentMonthlyStatement(user.id, range);
    const csv = formatStudentBillingCsv(statement);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="messline-billing-${range.monthKey}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (user.role === Role.SECRETARY) {
    const summary = await getSecretaryMonthlyBillingSummary(range);
    const csv = formatSecretaryBillingCsv(summary);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="messline-student-billing-${range.monthKey}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}
