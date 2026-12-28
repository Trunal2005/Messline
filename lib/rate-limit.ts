import { logger } from "./logger";

export type RateLimitConfig = {
  windowMs: number;
  maxRequests: number;
  maxKeys?: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export const LOGIN_RATE_LIMIT: RateLimitConfig = {
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 10,
  maxKeys: 5000,
};

export const BOOKING_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 30,
  maxKeys: 5000,
};

export const COMPLAINT_RATE_LIMIT: RateLimitConfig = {
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 10,
  maxKeys: 5000,
};

/**
 * Bounded in-memory sliding-window rate limiter intended for Messline's
 * single-instance deployment. Expired timestamps are pruned on write and
 * oldest keys are evicted when `maxKeys` is reached to prevent unbounded growth.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(private readonly config: RateLimitConfig) {
    this.maxKeys = config.maxKeys ?? 5000;
  }

  check(key: string, nowMs: number = Date.now()): RateLimitResult {
    const windowStart = nowMs - this.config.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > windowStart);

    if (active.length >= this.config.maxRequests) {
      this.buckets.set(key, active);
      const oldestActive = active[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldestActive + this.config.windowMs - nowMs);
      const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    active.push(nowMs);
    this.buckets.delete(key); // refresh insertion order for simple LRU eviction
    this.buckets.set(key, active);
    this.prune(windowStart);

    return {
      allowed: true,
      remaining: Math.max(0, this.config.maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key === undefined) {
      this.buckets.clear();
    } else {
      this.buckets.delete(key);
    }
  }

  get size(): number {
    return this.buckets.size;
  }

  private prune(windowStart: number): void {
    if (this.buckets.size <= this.maxKeys) return;

    for (const [bucketKey, timestamps] of Array.from(this.buckets.entries())) {
      const stillActive = timestamps.filter((ts) => ts > windowStart);
      if (stillActive.length === 0) {
        this.buckets.delete(bucketKey);
      } else {
        this.buckets.set(bucketKey, stillActive);
      }
      if (this.buckets.size <= this.maxKeys) return;
    }

    // If still above cap (all active), evict oldest-inserted keys.
    while (this.buckets.size > this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}

const loginLimiter = new SlidingWindowRateLimiter(LOGIN_RATE_LIMIT);
const bookingLimiter = new SlidingWindowRateLimiter(BOOKING_RATE_LIMIT);
const complaintLimiter = new SlidingWindowRateLimiter(COMPLAINT_RATE_LIMIT);

export function checkLoginRateLimit(
  email: string,
  ip: string = "unknown",
  nowMs: number = Date.now(),
): RateLimitResult {
  const key = `login:${ip.trim().toLowerCase()}:${email.trim().toLowerCase()}`;
  const result = loginLimiter.check(key, nowMs);
  if (!result.allowed) {
    logger.warn("rate_limit_exceeded", {
      meta: { scope: "login", retryAfterSeconds: result.retryAfterSeconds },
    });
  }
  return result;
}

export function checkBookingRateLimit(
  userId: string,
  nowMs: number = Date.now(),
): RateLimitResult {
  const result = bookingLimiter.check(`booking:${userId}`, nowMs);
  if (!result.allowed) {
    logger.warn("rate_limit_exceeded", {
      userId,
      meta: { scope: "booking", retryAfterSeconds: result.retryAfterSeconds },
    });
  }
  return result;
}

export function checkComplaintRateLimit(
  userId: string,
  nowMs: number = Date.now(),
): RateLimitResult {
  const result = complaintLimiter.check(`complaint:${userId}`, nowMs);
  if (!result.allowed) {
    logger.warn("rate_limit_exceeded", {
      userId,
      meta: { scope: "complaint", retryAfterSeconds: result.retryAfterSeconds },
    });
  }
  return result;
}
