import assert from "node:assert/strict";
import test from "node:test";
import { eq } from "drizzle-orm";
import { AuthError, resolveEnvironment } from "@/lib/auth";
import { ingestEvent } from "@/lib/ingest";
import { loadGatewayContext } from "@/lib/gateway/context";
import { usageEvents } from "@/lib/db/schema";
import { addPricing, createOrg, createProject, createTestApiKey, createTestDb, testCtx } from "./helpers/db";

test("environment-scoped context cannot be overridden", () => {
  const dev = { environment: "development" };
  assert.equal(resolveEnvironment(dev, undefined), "development");
  assert.equal(resolveEnvironment(dev, "development"), "development");
  assert.equal(resolveEnvironment(dev, "  DEVELOPMENT "), "development");

  assert.throws(
    () => resolveEnvironment(dev, "production"),
    (error: unknown) => error instanceof AuthError && error.code === "environment_forbidden",
  );
  assert.throws(
    () => resolveEnvironment({ environment: "production" }, "development"),
    (error: unknown) => error instanceof AuthError && error.code === "environment_forbidden",
  );

  assert.equal(resolveEnvironment({ environment: null }, "staging"), "staging");
  assert.equal(resolveEnvironment({ environment: null }, undefined), "production");
});

test("ingestion enforces the key environment and records the bound value", async () => {
  const { db, close } = await createTestDb();
  try {
    const orgId = await createOrg(db);
    const projectId = await createProject(db, orgId);
    await addPricing(db, { provider: "openai", model: "gpt-4.1-mini", inputPerM: 0.4, outputPerM: 1.6 });
    const apiKeyId = await createTestApiKey(db, orgId, projectId);

    const devCtx = testCtx(orgId, projectId, { environment: "development", apiKeyId });
    const event = {
      provider: "openai" as const,
      model: "gpt-4.1-mini",
      inputTokens: 1_000,
      outputTokens: 100,
    };

    await assert.rejects(
      ingestEvent(db, devCtx, { ...event, environment: "production" }),
      (error: unknown) =>
        error instanceof Error && "code" in error && (error as { code?: string }).code === "environment_forbidden",
    );

    const accepted = await ingestEvent(db, devCtx, { ...event, environment: "development" });
    assert.equal(accepted.duplicate, false);

    const implicit = await ingestEvent(db, devCtx, { ...event, requestId: "implicit-dev", environment: undefined });
    assert.equal(implicit.duplicate, false);

    const rows = await db
      .select({ environment: usageEvents.environment })
      .from(usageEvents)
      .where(eq(usageEvents.orgId, orgId));
    assert.deepEqual(rows.map((r) => r.environment), ["development", "development"]);

    const prodCtx = testCtx(orgId, projectId, { environment: "production", apiKeyId });
    await assert.rejects(
      ingestEvent(db, prodCtx, { ...event, requestId: "cross-env", environment: "development" }),
      (error: unknown) => error instanceof Error && "code" in error,
    );
  } finally {
    await close();
  }
});

test("gateway context rejects conflicting environment overrides", async () => {
  const { db, close } = await createTestDb();
  try {
    const orgId = await createOrg(db);
    const projectId = await createProject(db, orgId);
    const ctx = testCtx(orgId, projectId, { environment: "development" });

    await assert.rejects(
      loadGatewayContext(db, ctx, { environment: "production" }),
      (error: unknown) => error instanceof AuthError && error.code === "environment_forbidden",
    );

    const context = await loadGatewayContext(db, ctx, {});
    assert.equal(context.environment, "development");

    const anyKey = await loadGatewayContext(db, testCtx(orgId, projectId, { environment: null }), {
      environment: "staging",
    });
    assert.equal(anyKey.environment, "staging");
  } finally {
    await close();
  }
});
