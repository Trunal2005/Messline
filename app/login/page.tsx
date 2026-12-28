import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { compare } from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSession, getCurrentUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { checkLoginRateLimit } from "@/lib/rate-limit";

export const metadata: Metadata = {
  title: "Sign in | Messline",
};

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

async function login(formData: FormData) {
  "use server";

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) redirect("/login?error=1");

  const headerStore = headers();
  const forwardedFor = headerStore.get("x-forwarded-for");
  const clientIp = forwardedFor ? forwardedFor.split(",")[0].trim() : "unknown";
  const rateLimit = checkLoginRateLimit(parsed.data.email, clientIp);
  if (!rateLimit.allowed) {
    logger.warn("auth.login_rate_limited", {
      meta: { retryAfterSeconds: rateLimit.retryAfterSeconds },
    });
    redirect("/login?error=rate_limited");
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  const passwordOk = user ? await compare(parsed.data.password, user.password) : false;
  // Same redirect for an unknown email and a wrong password.
  if (!user || !passwordOk) {
    logger.warn("auth.login_failed", {
      meta: { reason: user ? "invalid_password" : "unknown_email" },
    });
    redirect("/login?error=1");
  }

  logger.info("auth.login_succeeded", { userId: user.id, role: user.role });
  createSession(user.id);
  redirect("/");
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: { error?: string };
}) {
  if (await getCurrentUser()) redirect("/");

  const hasError = Boolean(searchParams.error);
  const errorId = "signin-error";

  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <div className="rounded-lg border border-neutral-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold">Sign in</h1>

        {searchParams.error ? (
          <p id={errorId} role="alert" className="mt-4 text-sm text-red-700">
            {searchParams.error === "rate_limited"
              ? "Too many sign-in attempts. Please wait a few minutes and try again."
              : "Wrong email or password."}
          </p>
        ) : null}

        <form action={login} className="mt-6 space-y-4">
          <label className="block text-sm">
            Email
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              aria-invalid={hasError ? "true" : undefined}
              aria-describedby={hasError ? errorId : undefined}
              className="mt-1 w-full rounded border border-neutral-300 px-3 py-2"
            />
          </label>
          <label className="block text-sm">
            Password
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              aria-invalid={hasError ? "true" : undefined}
              aria-describedby={hasError ? errorId : undefined}
              className="mt-1 w-full rounded border border-neutral-300 px-3 py-2"
            />
          </label>
          <button
            type="submit"
            className="w-full rounded bg-neutral-900 px-4 py-2 text-sm text-white hover:bg-neutral-800"
          >
            Sign in
          </button>
        </form>
      </div>

      <p className="mt-6 text-sm">
        <Link href="/" className="underline">
          Back to home
        </Link>
      </p>
    </main>
  );
}