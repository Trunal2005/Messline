import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const DB_TIMEOUT_MS = 2500;

export async function GET() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const queryPromise = prisma.$queryRaw`SELECT 1`;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("health_check_timeout")), DB_TIMEOUT_MS);
    });

    await Promise.race([queryPromise, timeoutPromise]);

    return NextResponse.json(
      { status: "ok", db: "up" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    logger.error("health_check_failed", {
      meta: { error: err instanceof Error ? err.message : "unknown_error" },
    });
    return NextResponse.json(
      { status: "degraded", db: "down" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}
