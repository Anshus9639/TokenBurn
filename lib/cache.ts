import { logEvent } from "./log";

type Bucket = { count: number; resetAt: number };
type CacheEntry = { value: unknown; expiresAt: number };

type RedisState = {
  failures: number;
  lastError: string | null;
  lastFailureAt: number | null;
  lastOkAt: number | null;
  lastLoggedAt: number;
};

const globalCache = globalThis as unknown as {
  __tokenburnCache?: Map<string, CacheEntry>;
  __tokenburnLimiter?: Map<string, Bucket>;
  __tokenburnRedis?: RedisState;
};

const store = (globalCache.__tokenburnCache ??= new Map());
const buckets = (globalCache.__tokenburnLimiter ??= new Map());
const redis = (globalCache.__tokenburnRedis ??= {
  failures: 0,
  lastError: null,
  lastFailureAt: null,
  lastOkAt: null,
  lastLoggedAt: 0,
});

const REDIS_TIMEOUT_MS = 1_500;
const FAILURE_LOG_INTERVAL_MS = 60_000;

let fetchOverride: typeof fetch | null = null;

/** Test seam: inject a transport without touching the network. */
export function __setRateLimitFetchForTests(impl: typeof fetch | null) {
  fetchOverride = impl;
}

/** Test seam: clear in-memory buckets and Redis failure state between cases. */
export function __resetRateLimitStateForTests() {
  buckets.clear();
  redis.failures = 0;
  redis.lastError = null;
  redis.lastFailureAt = null;
  redis.lastOkAt = null;
  redis.lastLoggedAt = 0;
  fetchOverride = null;
}

function redisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token ? { url, token } : null;
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

type RedisReply = { ok: true; result: unknown } | { ok: false; error: string };

async function upstash(command: unknown[]): Promise<RedisReply> {
  const cfg = redisConfig();
  if (!cfg) return { ok: false, error: "not_configured" };
  const transport = fetchOverride ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REDIS_TIMEOUT_MS);
  try {
    const res = await transport(cfg.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    const data = (await res.json()) as { result?: unknown };
    return { ok: true, result: data.result ?? null };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return { ok: false, error: aborted ? "timeout" : "transport_error" };
  } finally {
    clearTimeout(timer);
  }
}

function markFailure(reason: string) {
  const now = Date.now();
  redis.failures += 1;
  redis.lastError = reason;
  redis.lastFailureAt = now;
  if (redis.failures === 1 || now - redis.lastLoggedAt > FAILURE_LOG_INTERVAL_MS) {
    redis.lastLoggedAt = now;
    logEvent("warn", "ratelimit.redis_unavailable", {
      reason,
      failures: redis.failures,
      failMode: isProduction() ? "closed" : "open",
    });
  }
}

function markSuccess() {
  if (redis.failures > 0) {
    logEvent("info", "ratelimit.redis_recovered", {
      failures: redis.failures,
      outageMs: redis.lastFailureAt ? Date.now() - redis.lastFailureAt : null,
    });
  }
  redis.failures = 0;
  redis.lastError = null;
  redis.lastOkAt = Date.now();
}

export type RateLimitBackend = "redis" | "memory" | "unavailable";

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  resetAt: number;
  backend: RateLimitBackend;
  reason?: "backend_unavailable";
};

/**
 * Fixed-window rate limit. With Upstash configured, the counter is shared across instances.
 * If Redis fails and this is a production process, the request is denied (fail closed) rather
 * than silently switching to per-process memory and allowing N× the configured rate. In
 * development/test the failure fails open to the in-memory bucket and is logged.
 */
export async function rateLimit(key: string, limit = 120, windowMs = 60_000): Promise<RateLimitResult> {
  const windowSec = Math.ceil(windowMs / 1000);
  const cfg = redisConfig();
  if (cfg) {
    const windowKey = `rl:${key}:${Math.floor(Date.now() / windowMs)}`;
    const reply = await upstash(["INCR", windowKey]);
    if (reply.ok && typeof reply.result === "number") {
      // Best-effort TTL; a lost EXPIRE only leaves a stale window key, never a lockout,
      // because the window bucket changes the key on the next window.
      await upstash(["EXPIRE", windowKey, windowSec]);
      markSuccess();
      return {
        ok: reply.result <= limit,
        remaining: Math.max(0, limit - reply.result),
        resetAt: Date.now() + windowMs,
        backend: "redis",
      };
    }
    markFailure(reply.ok ? "unexpected_reply" : reply.error);
    if (isProduction()) {
      return {
        ok: false,
        remaining: 0,
        resetAt: Date.now() + windowMs,
        backend: "unavailable",
        reason: "backend_unavailable",
      };
    }
  }
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, resetAt: now + windowMs, backend: "memory" };
  }
  existing.count += 1;
  if (buckets.size > 10_000) {
    for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
  }
  return {
    ok: existing.count <= limit,
    remaining: Math.max(0, limit - existing.count),
    resetAt: existing.resetAt,
    backend: "memory",
  };
}

export type RateLimitDiagnostics = {
  configured: boolean;
  backend: "redis" | "in-memory";
  reachable: boolean | null;
  latencyMs: number | null;
  failMode: "fail_closed" | "fail_open_memory" | "single_instance_memory";
  failures: number;
  lastError: string | null;
  checkedAt: string;
};

/** Health probe: never throws, never returns the Redis URL or token. */
export async function rateLimitDiagnostics(): Promise<RateLimitDiagnostics> {
  const cfg = redisConfig();
  const checkedAt = new Date().toISOString();
  if (!cfg) {
    return {
      configured: false,
      backend: "in-memory",
      reachable: null,
      latencyMs: null,
      failMode: "single_instance_memory",
      failures: 0,
      lastError: null,
      checkedAt,
    };
  }
  const started = Date.now();
  const reply = await upstash(["PING"]);
  if (reply.ok) markSuccess();
  else markFailure(reply.error);
  return {
    configured: true,
    backend: "redis",
    reachable: reply.ok,
    latencyMs: Date.now() - started,
    failMode: isProduction() ? "fail_closed" : "fail_open_memory",
    failures: redis.failures,
    lastError: reply.ok ? redis.lastError : reply.error,
    checkedAt,
  };
}

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value as T;
  const value = await fn();
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (store.size > 500) {
    const now = Date.now();
    for (const [k, v] of store) if (v.expiresAt < now) store.delete(k);
  }
  return value;
}

export function invalidateCache(prefix: string) {
  for (const key of store.keys()) if (key.startsWith(prefix)) store.delete(key);
}
