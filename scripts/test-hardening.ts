import assert from "node:assert/strict";
import { formatLogEntry, redactSensitiveData } from "../lib/logger";
import { SlidingWindowRateLimiter } from "../lib/rate-limit";
import { summarizeInvariantChecks } from "../lib/invariants";

function testLoggerRedaction() {
  const circular: Record<string, unknown> = { ok: true };
  circular.self = circular;

  const redacted = redactSensitiveData({
    user: "student@messline.test",
    password: "super-secret-password",
    nested: {
      cookie: "messline_session=abc",
      authorization: "Bearer xyz",
      SESSION_SECRET: "topsecret",
      apiKey: "sk-123",
      safeField: "visible",
    },
    circular,
  }) as Record<string, unknown>;

  assert.equal(redacted.user, "student@messline.test");
  assert.equal(redacted.password, "[REDACTED]");
  const nested = redacted.nested as Record<string, unknown>;
  assert.equal(nested.cookie, "[REDACTED]");
  assert.equal(nested.authorization, "[REDACTED]");
  assert.equal(nested.SESSION_SECRET, "[REDACTED]");
  assert.equal(nested.apiKey, "[REDACTED]");
  assert.equal(nested.safeField, "visible");
  const circ = redacted.circular as Record<string, unknown>;
  assert.equal(circ.self, "[CIRCULAR]");

  const line = formatLogEntry("warn", "auth.login_failed", {
    requestId: "req-1",
    userId: "u-1",
    role: "STUDENT",
    meta: { password: "secret", attempt: 3 },
  });
  const parsed = JSON.parse(line);
  assert.equal(parsed.level, "warn");
  assert.equal(parsed.event, "auth.login_failed");
  assert.equal(parsed.requestId, "req-1");
  assert.equal(parsed.meta.password, "[REDACTED]");
  assert.equal(parsed.meta.attempt, 3);
}

function testRateLimiterWindowAndPruning() {
  const limiter = new SlidingWindowRateLimiter({
    windowMs: 1000,
    maxRequests: 3,
    maxKeys: 2,
  });

  const t0 = 10_000;
  assert.equal(limiter.check("k1", t0).allowed, true);
  assert.equal(limiter.check("k1", t0 + 100).allowed, true);
  const third = limiter.check("k1", t0 + 200);
  assert.equal(third.allowed, true);
  assert.equal(third.remaining, 0);

  const blocked = limiter.check("k1", t0 + 300);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // After window expires, requests are allowed again.
  const reset = limiter.check("k1", t0 + 1001);
  assert.equal(reset.allowed, true);

  // Bounded maxKeys pruning prevents unbounded memory growth.
  limiter.check("k2", t0 + 1100);
  limiter.check("k3", t0 + 1200);
  assert.ok(limiter.size <= 2, `Expected size <= 2, got ${limiter.size}`);
}

function testInvariantSummary() {
  const passReport = summarizeInvariantChecks([
    {
      code: "OFFERING_NEGATIVE_STOCK",
      description: "no negative stock",
      ok: true,
      violationCount: 0,
      sampleIds: [],
    },
  ]);
  assert.equal(passReport.ok, true);
  assert.equal(passReport.totalViolations, 0);

  const failReport = summarizeInvariantChecks([
    {
      code: "OFFERING_NEGATIVE_STOCK",
      description: "no negative stock",
      ok: true,
      violationCount: 0,
      sampleIds: [],
    },
    {
      code: "DUPLICATE_OPEN_BOOKING",
      description: "no dupes",
      ok: false,
      violationCount: 2,
      sampleIds: ["u1:o1", "u2:o2"],
    },
  ]);
  assert.equal(failReport.ok, false);
  assert.equal(failReport.totalViolations, 2);
}

testLoggerRedaction();
testRateLimiterWindowAndPruning();
testInvariantSummary();
console.log("All hardening checks passed (logger redaction, rate limiter, invariant summary).");
