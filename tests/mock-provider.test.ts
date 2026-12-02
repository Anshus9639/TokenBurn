import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb, createOrg, createProject, createTestApiKey, addPricing, testCtx } from "./helpers/db";
import type { AppDb } from "@/lib/db/client";
import { usageEvents } from "@/lib/db/schema";
import { getAdapter } from "@/lib/providers";
import { MOCK_PRICING_CATALOG, buildMockReply, mockPromptText } from "@/lib/providers/mock";
import { getActiveCatalog, resolvePricing } from "@/lib/pricing-db";
import { completeChat, streamChat, GatewayTransportError } from "@/lib/gateway/transport";
import { executeGatewayRequest } from "@/lib/gateway/orchestrate";
import { ingestEvent, IngestionError } from "@/lib/ingest";
import { resetCircuits } from "@/lib/gateway/circuit";
import type { GatewayChatRequest } from "@/lib/gateway/types";

const MOCK_FLAG = "TOKENBURN_MOCK_PROVIDER";

function setMockFlag(value: string | undefined): string | undefined {
  const previous = process.env[MOCK_FLAG];
  if (value === undefined) delete process.env[MOCK_FLAG];
  else process.env[MOCK_FLAG] = value;
  return previous;
}

function request(overrides: Partial<GatewayChatRequest> = {}): GatewayChatRequest {
  return {
    model: "mock/echo-small",
    messages: [{ role: "user", content: "Explain cache hit rate in one sentence." }],
    ...overrides,
  };
}

describe("local mock provider", () => {
  let db: AppDb;
  let close: () => Promise<void>;

  before(async () => {
    resetCircuits();
    const created = await createTestDb();
    db = created.db;
    close = created.close;
    await addPricing(db, {
      provider: "mock",
      model: "echo-small",
      inputPerM: 0.1,
      cachedInputPerM: 0.02,
      outputPerM: 0.3,
      displayName: "Mock Echo Small",
    });
    await addPricing(db, {
      provider: "openai",
      model: "gpt-4.1-mini",
      inputPerM: 0.4,
      outputPerM: 1.6,
    });
  });

  after(async () => {
    delete process.env[MOCK_FLAG];
    await close();
  });

  it("registers the adapter without exposing mock models to real providers", () => {
    const adapter = getAdapter("mock");
    assert.ok(adapter);
    assert.equal(adapter.id, "mock");
    assert.equal(adapter.normalizeModel("mock/echo-large"), "echo-large");
    assert.equal(adapter.normalizeModel("ECHO-SMALL"), "echo-small");
    assert.deepEqual(getAdapter("openai")?.supportedModels.includes("echo-small"), false);
  });

  it("ships fixture pricing that is clearly unverified", () => {
    for (const seed of MOCK_PRICING_CATALOG) {
      assert.equal(seed.provider, "mock");
      assert.equal(seed.source, "mock-fixture");
      assert.match(seed.notes ?? "", /synthetic/i);
    }
  });

  it("hides mock pricing and catalog rows unless the operator opts in", async () => {
    const previous = setMockFlag(undefined);
    try {
      assert.equal(await resolvePricing(db, "mock", "echo-small", new Date()), null);
      const catalog = await getActiveCatalog(db);
      assert.equal(catalog.some((row) => row.provider === "mock"), false);
    } finally {
      setMockFlag(previous);
    }
  });

  it("resolves mock pricing and lists it when enabled", async () => {
    const previous = setMockFlag("true");
    try {
      const pricing = await resolvePricing(db, "mock", "echo-small", new Date());
      assert.ok(pricing);
      assert.equal(pricing.provider, "mock");
      assert.equal(pricing.verified, false);
      const catalog = await getActiveCatalog(db);
      assert.equal(catalog.some((row) => row.provider === "mock"), true);
    } finally {
      setMockFlag(previous);
    }
  });

  it("produces deterministic synthetic completions without a network call", async () => {
    const previous = setMockFlag("true");
    try {
      const first = await completeChat({
        provider: "mock",
        model: "echo-small",
        apiKey: "unused",
        request: request(),
        maxOutputTokens: 100,
        fetchImpl: (() => {
          throw new Error("mock provider must never call fetch");
        }) as unknown as typeof fetch,
      });
      const second = await completeChat({
        provider: "mock",
        model: "echo-small",
        apiKey: "unused",
        request: request(),
        maxOutputTokens: 100,
      });
      assert.equal(first.usage?.provenance, "synthetic");
      assert.equal(first.content, second.content);
      assert.equal(first.usage?.inputTokens, second.usage?.inputTokens);
      assert.equal(first.usage?.outputTokens, second.usage?.outputTokens);
      assert.match(first.content, /TokenBurn mock/);
      assert.match(first.content, /Synthetic response/);
    } finally {
      setMockFlag(previous);
    }
  });

  it("refuses mock completions when the flag is off", async () => {
    const previous = setMockFlag(undefined);
    try {
      await assert.rejects(
        () =>
          completeChat({
            provider: "mock",
            model: "echo-small",
            apiKey: "unused",
            request: request(),
            maxOutputTokens: 100,
          }),
        (error: unknown) => error instanceof GatewayTransportError && error.info.code === "mock_disabled",
      );
    } finally {
      setMockFlag(previous);
    }
  });

  it("streams OpenAI-shaped SSE with synthetic usage", async () => {
    const previous = setMockFlag("true");
    try {
      const { stream, done } = await streamChat({
        provider: "mock",
        model: "echo-small",
        apiKey: "unused",
        request: request({ stream: true }),
        maxOutputTokens: 100,
      });
      const text = await new Response(stream).text();
      assert.match(text, /data: \[DONE\]/);
      assert.match(text, /"usage"/);
      const completion = await done;
      assert.equal(completion.usage?.provenance, "synthetic");
      assert.equal(completion.finishReason, "stop");
    } finally {
      setMockFlag(previous);
    }
  });

  it("routes mock traffic end to end and stores it as synthetic", async () => {
    const previous = setMockFlag("true");
    try {
      const orgId = await createOrg(db, { hardLimitsEnabled: false });
      const projectId = await createProject(db, orgId);
      const apiKeyId = await createTestApiKey(db, orgId, projectId);
      const ctx = testCtx(orgId, projectId, { apiKeyId });

      const result = await executeGatewayRequest(
        db,
        ctx,
        request({ tokenburn: { feature: "mock-onboarding" } }),
      );
      assert.equal(result.kind, "response");
      if (result.kind !== "response") return;

      assert.equal(result.headers["x-tokenburn-synthetic"], "true");
      assert.equal(result.headers["x-tokenburn-usage-source"], "synthetic");
      const tokenburn = (result.body as Record<string, unknown>).tokenburn as Record<string, unknown>;
      assert.equal(tokenburn.synthetic, true);
      assert.ok(tokenburn.mock);

      const rows = await db.select().from(usageEvents).where(eq(usageEvents.orgId, orgId));
      const event = rows.find((row) => row.feature === "mock-onboarding");
      assert.ok(event);
      assert.equal(event.isSynthetic, true);
      assert.equal(event.usageSource, "synthetic");
      assert.equal(event.provider, "mock");
      assert.ok(Number(event.costUsd) > 0);
    } finally {
      setMockFlag(previous);
    }
  });

  it("ingestion rejects mock events while disabled and forces synthetic provenance when enabled", async () => {
    const orgId = await createOrg(db);
    const projectId = await createProject(db, orgId);
    const apiKeyId = await createTestApiKey(db, orgId, projectId);
    const ctx = testCtx(orgId, projectId, { apiKeyId });
    const event = {
      provider: "mock",
      model: "echo-small",
      inputTokens: 100,
      outputTokens: 20,
      feature: "mock-ingest",
    };

    const off = setMockFlag(undefined);
    try {
      await assert.rejects(
        () => ingestEvent(db, ctx, event),
        (error: unknown) => error instanceof IngestionError && error.code === "mock_disabled",
      );
    } finally {
      setMockFlag(off);
    }

    const on = setMockFlag("true");
    try {
      const result = await ingestEvent(db, ctx, { ...event, usageSource: "provider_reported" });
      assert.equal(result.provider, "mock");
      const [row] = await db
        .select()
        .from(usageEvents)
        .where(eq(usageEvents.id, result.id))
        .limit(1);
      assert.equal(row?.isSynthetic, true);
      assert.equal(row?.usageSource, "synthetic");
    } finally {
      setMockFlag(on);
    }
  });

  it("keeps mock prompts deterministic for tests", () => {
    const messages = [
      { role: "system", content: "You are terse." },
      { role: "user", content: "Hello" },
    ];
    assert.equal(mockPromptText(messages), "You are terse.\nHello");
    const first = buildMockReply({ messages, model: "echo-small", maxOutputTokens: 64 });
    const second = buildMockReply({ messages, model: "echo-small", maxOutputTokens: 64 });
    assert.deepEqual(first, second);
  });
});
