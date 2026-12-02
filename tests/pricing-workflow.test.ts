import assert from "node:assert/strict";
import test from "node:test";
import { can } from "@/lib/auth";
import { ingestEvent, IngestionError } from "@/lib/ingest";
import { computeCost } from "@/lib/pricing";
import {
  createPricingDraft,
  ensureCatalogRows,
  getActiveCatalog,
  getPricingHistory,
  PricingError,
  publishPricingVersion,
  resolvePricing,
  retirePricingVersion,
  type PricingDraftInput,
} from "@/lib/pricing-db";
import { addPricing, createOrg, createProject, createTestApiKey, createTestDb, testCtx } from "./helpers/db";

const ACTOR = { email: "admin@example.com" };

function draftInput(overrides: Partial<PricingDraftInput> = {}): PricingDraftInput {
  return {
    provider: "openai",
    model: "gpt-acme-1",
    displayName: "GPT Acme 1",
    family: "Acme",
    category: "mid",
    inputPerM: 1,
    cachedInputPerM: 0.1,
    outputPerM: 2,
    contextWindow: 128_000,
    maxOutput: 4_096,
    qualityScore: 70,
    typicalLatencyMs: 500,
    effectiveFrom: new Date("2026-06-01T00:00:00Z"),
    sourceUrl: "https://example.com/pricing",
    verified: true,
    ...overrides,
  };
}

async function setup() {
  const { db, close } = await createTestDb();
  const orgId = await createOrg(db);
  const projectId = await createProject(db, orgId);
  const apiKeyId = await createTestApiKey(db, orgId, projectId);
  const ctx = testCtx(orgId, projectId, { apiKeyId });
  return { db, close, ctx };
}

function usage(model: string, occurredAt: string) {
  return {
    provider: "openai",
    usageSource: "provider_reported",
    model,
    inputTokens: 1_000,
    outputTokens: 500,
    occurredAt,
  };
}

test("draft pricing versions are never billable until an admin publishes them", async () => {
  const { db, close, ctx } = await setup();
  try {
    const draft = await createPricingDraft(db, draftInput(), ACTOR);
    assert.equal(draft.status, "draft");
    assert.equal(draft.version, 1);

    // Invisible to the cost engine and to the routing catalog while in draft.
    assert.equal(await resolvePricing(db, "openai", "gpt-acme-1", new Date("2026-08-01T00:00:00Z")), null);
    const active = await getActiveCatalog(db, new Date("2026-08-01T00:00:00Z"));
    assert.equal(active.some((row) => row.model === "gpt-acme-1"), false);

    await assert.rejects(
      ingestEvent(db, ctx, usage("gpt-acme-1", "2026-08-01T00:00:00Z")),
      (error: unknown) =>
        error instanceof IngestionError &&
        error.code === "pricing_missing" &&
        (error.details as { reason?: string }).reason === "draft_only",
    );

    const published = await publishPricingVersion(db, draft.id, ACTOR);
    assert.equal(published.status, "published");
    assert.equal(published.publishedBy, ACTOR.email);

    const resolved = await resolvePricing(db, "openai", "gpt-acme-1", new Date("2026-08-01T00:00:00Z"));
    assert.equal(resolved?.version, 1);
    assert.equal(resolved?.inputPerM, 1);

    const result = await ingestEvent(db, ctx, usage("gpt-acme-1", "2026-08-01T00:00:00Z"));
    assert.equal(result.pricingVersion, 1);
    assert.equal(result.costUsd, 0.002);
  } finally {
    await close();
  }
});

test("publishing a new version supersedes the old one from its effective date and keeps history", async () => {
  const { db, close, ctx } = await setup();
  try {
    await addPricing(db, {
      provider: "openai",
      model: "gpt-acme-2",
      inputPerM: 1,
      cachedInputPerM: 0.1,
      outputPerM: 2,
      version: 1,
      effectiveFrom: new Date("2026-01-01T00:00:00Z"),
    });

    const draft = await createPricingDraft(
      db,
      draftInput({ model: "gpt-acme-2", inputPerM: 3, cachedInputPerM: 0.3, outputPerM: 6 }),
      ACTOR,
    );

    // The draft does not change billing for events inside its future effective window yet.
    assert.equal((await resolvePricing(db, "openai", "gpt-acme-2", new Date("2026-07-01T00:00:00Z")))?.version, 1);

    await publishPricingVersion(db, draft.id, ACTOR);

    const historical = await resolvePricing(db, "openai", "gpt-acme-2", new Date("2026-02-01T00:00:00Z"));
    assert.equal(historical?.version, 1);
    assert.equal(historical?.inputPerM, 1);

    const current = await resolvePricing(db, "openai", "gpt-acme-2", new Date("2026-07-01T00:00:00Z"));
    assert.equal(current?.version, 2);
    assert.equal(current?.inputPerM, 3);

    const history = await getPricingHistory(db, "openai", "gpt-acme-2");
    assert.equal(history.length, 2);
    const v1 = history.find((row) => row.version === 1)!;
    assert.equal(v1.supersededAt?.toISOString(), "2026-06-01T00:00:00.000Z");
    assert.equal(v1.inputPerM, 1);

    const active = (await getActiveCatalog(db, new Date("2026-07-01T00:00:00Z"))).filter((row) => row.model === "gpt-acme-2");
    assert.equal(active.length, 1);
    assert.equal(active[0]!.version, 2);

    // Late-arriving usage from before the change is re-costed with its original version.
    const backfilled = await ingestEvent(db, ctx, usage("gpt-acme-2", "2026-02-01T00:00:00Z"));
    assert.equal(backfilled.pricingVersion, 1);
    assert.equal(backfilled.costUsd, 0.002);

    const modern = await ingestEvent(db, ctx, usage("gpt-acme-2", "2026-07-01T00:00:00Z"));
    assert.equal(modern.pricingVersion, 2);
    assert.equal(modern.costUsd, 0.006);
  } finally {
    await close();
  }
});

test("retirement keeps history and rejects new usage with an explicit unpriced reason", async () => {
  const { db, close, ctx } = await setup();
  try {
    const id = await addPricing(db, {
      provider: "openai",
      model: "gpt-acme-3",
      inputPerM: 1,
      cachedInputPerM: 0.1,
      outputPerM: 2,
      effectiveFrom: new Date("2026-01-01T00:00:00Z"),
    });

    const retired = await retirePricingVersion(db, id, ACTOR);
    assert.equal(retired.status, "retired");

    assert.equal(await resolvePricing(db, "openai", "gpt-acme-3", new Date()), null);
    const historical = await resolvePricing(db, "openai", "gpt-acme-3", new Date("2026-02-01T00:00:00Z"));
    assert.equal(historical?.version, 1, "retired rates still price events from before retirement");

    const history = await getPricingHistory(db, "openai", "gpt-acme-3");
    assert.equal(history.length, 1);
    assert.equal(history[0]!.inputPerM, 1);

    await assert.rejects(
      ingestEvent(db, ctx, usage("gpt-acme-3", new Date().toISOString())),
      (error: unknown) =>
        error instanceof IngestionError &&
        error.code === "pricing_missing" &&
        (error.details as { reason?: string }).reason === "retired",
    );

    await assert.rejects(publishPricingVersion(db, id, ACTOR), (error: unknown) => error instanceof PricingError && error.code === "retired");
    await assert.rejects(retirePricingVersion(db, id, ACTOR), (error: unknown) => error instanceof PricingError && error.code === "already_retired");

    const draft = await createPricingDraft(db, draftInput({ model: "gpt-acme-4" }), ACTOR);
    await assert.rejects(retirePricingVersion(db, draft.id, ACTOR), (error: unknown) => error instanceof PricingError && error.code === "draft");
  } finally {
    await close();
  }
});

test("only admins and owners can publish pricing versions", () => {
  assert.equal(can("owner", "manage_pricing"), true);
  assert.equal(can("admin", "manage_pricing"), true);
  assert.equal(can("member", "manage_pricing"), false);
  assert.equal(can("viewer", "manage_pricing"), false);
});

test("catalog backfill labels verified and estimated rows distinctly", async () => {
  const { db, close } = await setup();
  try {
    const applied = await ensureCatalogRows(db);
    assert.ok(applied > 0, "seed catalog must insert rows");
    assert.equal(await ensureCatalogRows(db), 0, "catalog backfill is idempotent");

    const verified = (await getPricingHistory(db, "gemini", "gemini-3.8-flash"))[0]!;
    assert.equal(verified.verified, true);
    assert.equal(verified.status, "published");
    assert.equal(verified.source, "provider-pricing-page");
    assert.equal(verified.publishedBy, "catalog-verification");
    assert.match(verified.sourceUrl ?? "", /^https:\/\//);

    const estimate = (await getPricingHistory(db, "openai", "gpt-4.1"))[0]!;
    assert.equal(estimate.verified, false);
    assert.equal(estimate.source, "seed-estimate");
    assert.match(estimate.notes ?? "", /unverified/i);

    const active = await getActiveCatalog(db);
    assert.equal(active.some((row) => row.model === "llama-3.3-70b-versatile"), false);
    assert.equal((await getPricingHistory(db, "groq", "llama-3.3-70b-versatile")).length, 0);
  } finally {
    await close();
  }
});

test("catalog backfill supersedes an existing version without deleting it", async () => {
  const { db, close } = await setup();
  try {
    await addPricing(db, {
      provider: "gemini",
      model: "gemini-2.5-flash",
      inputPerM: 0.3,
      cachedInputPerM: 0.075,
      outputPerM: 2.5,
      version: 1,
      effectiveFrom: new Date("2026-01-01T00:00:00Z"),
    });

    await ensureCatalogRows(db);

    const history = await getPricingHistory(db, "gemini", "gemini-2.5-flash");
    assert.equal(history.length, 2, "both versions remain queryable");
    const v1 = history.find((row) => row.version === 1)!;
    const v2 = history.find((row) => row.version === 2)!;
    assert.equal(v1.supersededAt?.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(v1.cachedInputPerM, 0.075);
    assert.equal(v2.verified, true);
    assert.equal(v2.cachedInputPerM, 0.03);

    const legacy = await resolvePricing(db, "gemini", "gemini-2.5-flash", new Date("2026-02-01T00:00:00Z"));
    assert.equal(legacy?.version, 1, "historical events keep their original pricing version");

    const current = await resolvePricing(db, "gemini", "gemini-2.5-flash", new Date());
    assert.equal(current?.version, 2);
    assert.equal(
      computeCost(current!, { inputTokens: 1_000, outputTokens: 500 }).costUsd,
      computeCost(v2, { inputTokens: 1_000, outputTokens: 500 }).costUsd,
    );
  } finally {
    await close();
  }
});
