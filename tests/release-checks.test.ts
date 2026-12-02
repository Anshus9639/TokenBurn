import assert from "node:assert/strict";
import test from "node:test";
import { allowedText, scanLine, scanWorkingTree } from "../scripts/secret-scan";

test("secret scan flags credential-shaped strings", () => {
  // Built at runtime so the repository itself never contains a live-shaped literal.
  const key = ["sk", "live", "9f8e7d6c5b4a39281706f5e4"].join("-");
  const findings = scanLine("example.ts", 1, `const apiKey = "${key}";`);
  assert.ok(findings.length > 0, "a live-looking provider key must be reported");
});

test("secret scan allows placeholders, env references and known fixtures", () => {
  for (const text of [
    'const apiKey = "sk-not-a-real-key-1234567890";',
    "const apiKey = process.env.OPENAI_API_KEY;",
    "const apiKey = `${config.openaiKey}`;",
    'const apiKey = "placeholder-openai";',
    'const apiKey = "tb_live_8f4c2a91d7e5b3604e2c9a11";',
  ]) {
    assert.equal(scanLine("example.ts", 1, text).length, 0, text);
    assert.equal(allowedText(text), true, text);
  }
});

test("secret scan does not flag the repository itself", () => {
  assert.deepEqual(scanWorkingTree(), [], "tracked files must be free of credential-shaped strings");
});

test("production release gate rejects an unsafe signup configuration", async () => {
  const { validateEnv } = await import("@/lib/env");
  const base = {
    NODE_ENV: "production",
    AUTH_SECRET: "a".repeat(48),
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    DATABASE_URL: "postgres://tokenburn:secret@db.internal:5432/tokenburn",
  };
  const unsafe = validateEnv({ ...base, TOKENBURN_ALLOW_SIGNUP: "true" });
  assert.ok(
    unsafe.errors.some((e) => e.key === "TOKENBURN_ALLOW_SIGNUP"),
    "public signup without multi tenancy must fail the production check",
  );

  const safe = validateEnv({ ...base, TOKENBURN_ALLOW_SIGNUP: "true", TOKENBURN_TENANCY: "multi" });
  assert.equal(safe.errors.length, 0);
});
