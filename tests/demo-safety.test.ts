import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";
import { validateEnv } from "@/lib/env";
import {
  assertDemoSeedAllowed,
  demoCredentials,
  demoEnvIssues,
  isDemoModeEnabled,
} from "@/lib/demo";
import { apiKeys, users } from "@/lib/db/schema";
import { createTestDb } from "./helpers/db";

const PROD_BASE = {
  NODE_ENV: "production",
  AUTH_SECRET: "a".repeat(48),
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  DATABASE_URL: "postgres://tokenburn:secret@db.internal:5432/tokenburn",
};

test("production boot rejects demo seeding and demo credentials", () => {
  const seedEnabled = validateEnv({ ...PROD_BASE, TOKENBURN_DEMO_SEED: "1" });
  assert.ok(seedEnabled.errors.some((e) => e.key === "TOKENBURN_DEMO_SEED"));

  const creds = validateEnv({ ...PROD_BASE, DEMO_EMAIL: "x@example.com", DEMO_PASSWORD: "hunter2hunter2-placeholder" });
  assert.ok(creds.errors.some((e) => e.key === "DEMO_EMAIL"));
  assert.ok(creds.errors.some((e) => e.key === "DEMO_PASSWORD"));

  const apiKey = validateEnv({ ...PROD_BASE, DEMO_API_KEY: "tb_live_deadbeef_placeholder" });
  assert.ok(apiKey.errors.some((e) => e.key === "DEMO_API_KEY"));
});

test("production boot is clean without demo settings", () => {
  const result = validateEnv({ ...PROD_BASE });
  assert.deepEqual(demoEnvIssues(PROD_BASE, "production"), []);
  assert.equal(result.errors.filter((e) => /DEMO|demo/.test(e.key)).length, 0);
});

test("demo mode is development-only and never exposes credentials in production", () => {
  const devEnv = { NODE_ENV: "development", DEMO_EMAIL: "dev@example.com", DEMO_PASSWORD: "local-only-placeholder" };
  assert.equal(isDemoModeEnabled(devEnv, "development"), true);
  assert.deepEqual(demoCredentials(devEnv, "development"), { email: "dev@example.com", password: "local-only-placeholder" });

  const defaultDev = demoCredentials({ NODE_ENV: "development", TOKENBURN_DEMO_SEED: "1" }, "development");
  assert.equal(defaultDev, null, "there are no built-in demo credentials");
  assert.equal(
    demoCredentials({ NODE_ENV: "development", DEMO_EMAIL: "demo@example.com" }, "development"),
    null,
    "a password is required",
  );

  const prodEnv = { NODE_ENV: "production", TOKENBURN_DEMO_SEED: "1", DEMO_EMAIL: "dev@example.com" };
  assert.equal(isDemoModeEnabled(prodEnv, "production"), false);
  assert.equal(demoCredentials(prodEnv, "production"), null);
});

test("demo seeding refuses production and is not triggered by database boot", async () => {
  assert.throws(() => assertDemoSeedAllowed("production"), /production/i);
  assert.doesNotThrow(() => assertDemoSeedAllowed("development"));

  const { db, close } = await createTestDb();
  try {
    const seededUsers = await db.select({ id: users.id }).from(users);
    const seededKeys = await db.select({ id: apiKeys.id }).from(apiKeys).where(eq(apiKeys.prefix, "tb_live_"));
    assert.equal(seededUsers.length, 0, "fresh database must not contain demo users");
    assert.equal(seededKeys.length, 0, "fresh database must not contain demo API keys");
  } finally {
    await close();
  }
});
