import assert from "node:assert/strict";
import test from "node:test";
import {
  __resetRateLimitStateForTests,
  __setRateLimitFetchForTests,
  rateLimit,
  rateLimitDiagnostics,
} from "@/lib/cache";

const ENV_KEYS = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "NODE_ENV"] as const;

function setEnv(key: string, value: string | undefined) {
  const env = process.env as Record<string, string | undefined>;
  if (value === undefined) delete env[key];
  else env[key] = value;
}

function withEnv(values: Record<(typeof ENV_KEYS)[number], string | undefined>): () => void {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
    setEnv(key, values[key]);
  }
  return () => {
    for (const key of ENV_KEYS) setEnv(key, saved.get(key));
  };
}

function redisEnv(nodeEnv: string) {
  return {
    NODE_ENV: nodeEnv,
    UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "test-token",
  };
}

function json(result: unknown): Response {
  return new Response(JSON.stringify({ result }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function capture(level: "log" | "warn"): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const original = console[level];
  console[level] = (line?: unknown) => {
    lines.push(String(line));
  };
  return {
    lines,
    restore: () => {
      console[level] = original;
    },
  };
}

test("uses per-process memory when Upstash is not configured", async () => {
  const restoreEnv = withEnv({ NODE_ENV: "development", UPSTASH_REDIS_REST_URL: undefined, UPSTASH_REDIS_REST_TOKEN: undefined });
  try {
    __resetRateLimitStateForTests();
    const first = await rateLimit("memory-bucket", 2, 60_000);
    assert.equal(first.backend, "memory");
    assert.equal(first.ok, true);
    assert.equal(first.remaining, 1);
    assert.equal((await rateLimit("memory-bucket", 2, 60_000)).ok, true);
    const blocked = await rateLimit("memory-bucket", 2, 60_000);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.remaining, 0);

    const diagnostics = await rateLimitDiagnostics();
    assert.equal(diagnostics.configured, false);
    assert.equal(diagnostics.backend, "in-memory");
    assert.equal(diagnostics.reachable, null);
    assert.equal(diagnostics.failMode, "single_instance_memory");
  } finally {
    restoreEnv();
  }
});

test("shares the counter through Redis when the REST API replies", async () => {
  const restoreEnv = withEnv(redisEnv("production"));
  const calls: unknown[][] = [];
  let count = 0;
  __resetRateLimitStateForTests();
  __setRateLimitFetchForTests(async (_url, init) => {
    const command = JSON.parse(String(init?.body)) as unknown[];
    calls.push(command);
    if (command[0] === "INCR") return json(++count);
    if (command[0] === "PING") return json("PONG");
    return json(1);
  });
  try {
    const first = await rateLimit("redis-bucket", 2, 60_000);
    assert.equal(first.backend, "redis");
    assert.equal(first.ok, true);
    assert.equal(first.remaining, 1);
    assert.equal((await rateLimit("redis-bucket", 2, 60_000)).ok, true);
    assert.equal((await rateLimit("redis-bucket", 2, 60_000)).ok, false);
    assert.equal(calls[0]![0], "INCR");
    assert.ok(calls.some((command) => command[0] === "EXPIRE"), "the window key receives a TTL");

    const diagnostics = await rateLimitDiagnostics();
    assert.equal(diagnostics.configured, true);
    assert.equal(diagnostics.backend, "redis");
    assert.equal(diagnostics.reachable, true);
    assert.equal(diagnostics.failMode, "fail_closed");
    assert.ok(typeof diagnostics.latencyMs === "number" && diagnostics.latencyMs >= 0);
  } finally {
    __resetRateLimitStateForTests();
    restoreEnv();
  }
});

test("production fails closed when Redis is unreachable and logs it", async () => {
  const restoreEnv = withEnv(redisEnv("production"));
  const logs = capture("warn");
  __resetRateLimitStateForTests();
  __setRateLimitFetchForTests(async () => {
    throw new Error("connection refused");
  });
  try {
    const result = await rateLimit("outage", 10, 60_000);
    assert.equal(result.backend, "unavailable");
    assert.equal(result.ok, false);
    assert.equal(result.reason, "backend_unavailable");

    const emitted = logs.lines
      .map((line) => JSON.parse(line) as { event?: string; failMode?: string; reason?: string })
      .find((line) => line.event === "ratelimit.redis_unavailable");
    assert.ok(emitted, "an outage must emit a structured warning");
    assert.equal(emitted!.failMode, "closed");
    assert.equal(emitted!.reason, "transport_error");

    const diagnostics = await rateLimitDiagnostics();
    assert.equal(diagnostics.reachable, false);
    assert.equal(diagnostics.failMode, "fail_closed");
    assert.equal(diagnostics.lastError, "transport_error");
  } finally {
    __resetRateLimitStateForTests();
    logs.restore();
    restoreEnv();
  }
});

test("a hanging Redis times out instead of blocking the request", async () => {
  const restoreEnv = withEnv(redisEnv("production"));
  __resetRateLimitStateForTests();
  __setRateLimitFetchForTests((_url, init) => {
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      });
    });
  });
  try {
    const started = Date.now();
    const result = await rateLimit("slow", 10, 60_000);
    const elapsed = Date.now() - started;
    assert.equal(result.backend, "unavailable");
    assert.ok(elapsed >= 1_400, `timeout should wait for the deadline, got ${elapsed}ms`);
    assert.ok(elapsed < 5_000, `timeout should not hang, got ${elapsed}ms`);
  } finally {
    __resetRateLimitStateForTests();
    restoreEnv();
  }
});

test("recovers automatically once Redis replies again", async () => {
  const restoreEnv = withEnv(redisEnv("production"));
  const warnings = capture("warn");
  const infos = capture("log");
  let healthy = false;
  __resetRateLimitStateForTests();
  __setRateLimitFetchForTests(async () => {
    if (!healthy) throw new Error("connection refused");
    return json(1);
  });
  try {
    assert.equal((await rateLimit("recovery", 10, 60_000)).backend, "unavailable");

    healthy = true;
    const recovered = await rateLimit("recovery", 10, 60_000);
    assert.equal(recovered.backend, "redis");
    assert.equal(recovered.ok, true);

    const recoveryEvent = infos.lines
      .map((line) => JSON.parse(line) as { event?: string; failures?: number })
      .find((line) => line.event === "ratelimit.redis_recovered");
    assert.ok(recoveryEvent, "recovery must emit a structured info event");
    assert.ok((recoveryEvent!.failures ?? 0) >= 1);

    const diagnostics = await rateLimitDiagnostics();
    assert.equal(diagnostics.reachable, true);
    assert.equal(diagnostics.failures, 0);
  } finally {
    __resetRateLimitStateForTests();
    warnings.restore();
    infos.restore();
    restoreEnv();
  }
});

test("development fails open to memory when Redis is unreachable", async () => {
  const restoreEnv = withEnv(redisEnv("development"));
  const warnings = capture("warn");
  __resetRateLimitStateForTests();
  __setRateLimitFetchForTests(async () => {
    throw new Error("connection refused");
  });
  try {
    const result = await rateLimit("dev-fallback", 10, 60_000);
    assert.equal(result.backend, "memory");
    assert.equal(result.ok, true);
    const emitted = warnings.lines
      .map((line) => JSON.parse(line) as { event?: string; failMode?: string })
      .find((line) => line.event === "ratelimit.redis_unavailable");
    assert.ok(emitted);
    assert.equal(emitted!.failMode, "open");

    const diagnostics = await rateLimitDiagnostics();
    assert.equal(diagnostics.failMode, "fail_open_memory");
    assert.equal(diagnostics.reachable, false);
  } finally {
    __resetRateLimitStateForTests();
    warnings.restore();
    restoreEnv();
  }
});
