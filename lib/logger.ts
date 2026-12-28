export type LogLevel = "info" | "warn" | "error";

export type LogContext = {
  requestId?: string;
  userId?: string;
  role?: string;
  meta?: Record<string, unknown>;
};

const SENSITIVE_KEY_PATTERN =
  /password|passwd|cookie|authorization|secret|token|session_secret|apikey|api_key/i;

const MAX_DEPTH = 6;

/**
 * Recursively redacts sensitive keys from log metadata and guards against
 * circular references and deeply nested objects.
 */
export function redactSensitiveData(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
  depth: number = 0,
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }
  if (typeof value !== "object") return String(value);

  if (depth >= MAX_DEPTH) return "[TRUNCATED]";
  if (seen.has(value as object)) return "[CIRCULAR]";
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, seen, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = "[REDACTED]";
    } else {
      out[key] = redactSensitiveData(entry, seen, depth + 1);
    }
  }
  return out;
}

export function formatLogEntry(
  level: LogLevel,
  event: string,
  context: LogContext = {},
): string {
  const entry: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    event,
  };
  if (context.requestId) entry.requestId = context.requestId;
  if (context.userId) entry.userId = context.userId;
  if (context.role) entry.role = context.role;
  if (context.meta) entry.meta = redactSensitiveData(context.meta);
  return JSON.stringify(entry);
}

export function logEvent(
  level: LogLevel,
  event: string,
  context: LogContext = {},
): void {
  const line = formatLogEntry(level, event, context);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export const logger = {
  info: (event: string, context?: LogContext) => logEvent("info", event, context),
  warn: (event: string, context?: LogContext) => logEvent("warn", event, context),
  error: (event: string, context?: LogContext) => logEvent("error", event, context),
};
