import assert from "node:assert/strict";
import test from "node:test";
import { databaseBackend, validateEnv } from "@/lib/env";

const PROD_SECRETS = {
  NODE_ENV: "production",
  AUTH_SECRET: "a".repeat(48),
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
};

test("production requires PostgreSQL and rejects the PGlite fallback", () => {
  const missing = validateEnv({ ...PROD_SECRETS });
  const issue = missing.errors.find((e) => e.key === "DATABASE_URL");
  assert.ok(issue, "missing DATABASE_URL must be a production error");
  assert.match(issue!.message, /required in production/i);

  const pgliteDir = validateEnv({ ...PROD_SECRETS, DATABASE_URL: "postgres://u:p@h:5432/db", PGLITE_DATA_DIR: ".data/pg" });
  assert.ok(pgliteDir.errors.some((e) => e.key === "PGLITE_DATA_DIR"));

  const valid = validateEnv({ ...PROD_SECRETS, DATABASE_URL: "postgres://u:p@h:5432/db" });
  assert.equal(valid.errors.length, 0);
});

test("development keeps the embedded database available", () => {
  const dev = validateEnv({ NODE_ENV: "development" });
  assert.equal(dev.errors.length, 0);
  assert.equal(databaseBackend({ NODE_ENV: "development" }), "pglite");
  assert.equal(databaseBackend({ DATABASE_URL: "postgres://u:p@h:5432/db" }), "postgres");
});

test("backend probe never exposes connection details", () => {
  const url = "postgres://user:supersecret@db.internal:5432/tokenburn";
  const backend = databaseBackend({ DATABASE_URL: url });
  assert.equal(backend, "postgres");
  assert.ok(!String(backend).includes("supersecret"));
});
