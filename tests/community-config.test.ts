import assert from "node:assert/strict";
import test from "node:test";
import { communityConfig } from "@/lib/community/config";
import { validateEnv } from "@/lib/env";

const PROD = {
  NODE_ENV: "production",
  AUTH_SECRET: "a".repeat(48),
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  DATABASE_URL: "postgres://tokenburn:secret@db.internal:5432/tokenburn",
};

test("community defaults are single-tenant with public signup disabled", () => {
  const config = communityConfig({});
  assert.equal(config.edition, "Community");
  assert.equal(config.tenancy, "single");
  assert.equal(config.singleTenant, true);
  assert.equal(config.allowSignup, false);
  assert.equal(config.signupEnabled, false);
  assert.equal(config.setupToken, null);
});

test("public signup needs both multi tenancy and an explicit opt-in", () => {
  assert.equal(communityConfig({ TOKENBURN_ALLOW_SIGNUP: "true" }).signupEnabled, false);
  assert.equal(communityConfig({ TOKENBURN_TENANCY: "multi" }).signupEnabled, false);
  assert.equal(
    communityConfig({ TOKENBURN_TENANCY: "multi", TOKENBURN_ALLOW_SIGNUP: "true" }).signupEnabled,
    true,
  );
});

test("production refuses public signup in single-tenant mode", () => {
  const result = validateEnv({ ...PROD, TOKENBURN_ALLOW_SIGNUP: "true" });
  assert.ok(result.errors.some((issue) => issue.key === "TOKENBURN_ALLOW_SIGNUP"));
});

test("production accepts an explicit multi-tenant signup opt-in", () => {
  const result = validateEnv({
    ...PROD,
    TOKENBURN_TENANCY: "multi",
    TOKENBURN_ALLOW_SIGNUP: "true",
  });
  assert.equal(result.errors.length, 0);
});

test("invalid community settings fail validation", () => {
  const invalidTenancy = validateEnv({ ...PROD, TOKENBURN_TENANCY: "shared" });
  assert.ok(invalidTenancy.errors.some((issue) => issue.key === "TOKENBURN_TENANCY"));

  const invalidFlag = validateEnv({ ...PROD, TOKENBURN_ALLOW_SIGNUP: "yes" });
  assert.ok(invalidFlag.errors.some((issue) => issue.key === "TOKENBURN_ALLOW_SIGNUP"));

  const invalidBaseUrl = validateEnv({ ...PROD, TOKENBURN_BASE_URL: "ftp://tokenburn.local" });
  assert.ok(invalidBaseUrl.errors.some((issue) => issue.key === "TOKENBURN_BASE_URL"));

  const shortToken = validateEnv({ ...PROD, TOKENBURN_SETUP_TOKEN: "short" });
  assert.ok(shortToken.errors.some((issue) => issue.key === "TOKENBURN_SETUP_TOKEN"));
});

test("the mock provider is a production warning and never a silent default", () => {
  const off = validateEnv(PROD);
  assert.equal(off.warnings.some((issue) => issue.key === "TOKENBURN_MOCK_PROVIDER"), false);

  const on = validateEnv({ ...PROD, TOKENBURN_MOCK_PROVIDER: "true" });
  assert.equal(on.errors.length, 0);
  assert.ok(on.warnings.some((issue) => issue.key === "TOKENBURN_MOCK_PROVIDER"));
});
