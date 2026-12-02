import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { AppDb } from "@/lib/db/client";
import { usageEvents, type CostBreakdown } from "@/lib/db/schema";
import { resolvePricing, explainMissingPricing } from "@/lib/pricing-db";
import { computeCost } from "@/lib/pricing";
import { sha256 } from "@/lib/crypto";
import { getAdapter } from "@/lib/providers";
import { communityConfig } from "@/lib/community/config";
import { resolveEnvironment, type ApiKeyContext } from "@/lib/auth";
import { evaluateGovernance } from "@/lib/governance";

const MAX_TAGS = 32;
const MAX_TAG_KEY = 64;
const MAX_TAG_VALUE = 256;
const MAX_METADATA_KEYS = 64;
const MAX_METADATA_BYTES = 8 * 1024;
const MAX_METADATA_DEPTH = 4;
/** Keys TokenBurn writes itself; callers must not be able to spoof them. */
const RESERVED_METADATA_KEYS = new Set(["promptChars"]);

function jsonDepth(value: unknown, depth = 0): number {
  if (depth > MAX_METADATA_DEPTH) return depth;
  if (Array.isArray(value)) {
    return value.reduce<number>((max, item) => Math.max(max, jsonDepth(item, depth + 1)), depth);
  }
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).reduce<number>(
      (max, item) => Math.max(max, jsonDepth(item, depth + 1)),
      depth,
    );
  }
  return depth;
}

export const eventInputSchema = z
  .object({
    provider: z.enum(["openai", "anthropic", "gemini", "groq", "mistral", "mock"]),
    usageSource: z.enum(["provider_reported", "estimated", "reconciled", "synthetic"]).default("provider_reported"),
    model: z.string().trim().min(1).max(120),
    environment: z.string().trim().max(40).optional(),
    feature: z.string().trim().max(80).optional(),
    inputTokens: z.coerce.number().int().min(0).max(50_000_000),
    outputTokens: z.coerce.number().int().min(0).max(50_000_000).default(0),
    cachedInputTokens: z.coerce.number().int().min(0).max(50_000_000).default(0),
    cacheWriteTokens: z.coerce.number().int().min(0).max(50_000_000).default(0),
    reasoningTokens: z.coerce.number().int().min(0).max(50_000_000).default(0),
    latencyMs: z.coerce.number().int().min(0).max(3_600_000).default(0),
    statusCode: z.coerce.number().int().min(100).max(599).default(200),
    occurredAt: z.string().datetime({ offset: true }).optional(),
    requestId: z.string().trim().max(200).optional(),
    idempotencyKey: z.string().trim().max(200).optional(),
    promptHash: z.string().trim().max(200).optional(),
    promptText: z.string().max(200_000).optional(),
    endpoint: z.string().trim().max(300).optional(),
    tags: z.record(z.string(), z.string()).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.tags) {
      const entries = Object.entries(value.tags);
      if (entries.length > MAX_TAGS) {
        ctx.addIssue({
          code: "custom",
          path: ["tags"],
          message: `tags must contain at most ${MAX_TAGS} entries`,
        });
      }
      for (const [key, tagValue] of entries) {
        if (key.length > MAX_TAG_KEY || tagValue.length > MAX_TAG_VALUE) {
          ctx.addIssue({
            code: "custom",
            path: ["tags", key],
            message: `tag keys must be at most ${MAX_TAG_KEY} characters and values at most ${MAX_TAG_VALUE}`,
          });
          break;
        }
      }
    }

    if (value.metadata) {
      const keys = Object.keys(value.metadata);
      if (keys.length > MAX_METADATA_KEYS) {
        ctx.addIssue({
          code: "custom",
          path: ["metadata"],
          message: `metadata must contain at most ${MAX_METADATA_KEYS} keys`,
        });
      }
      if (keys.some((key) => RESERVED_METADATA_KEYS.has(key))) {
        ctx.addIssue({
          code: "custom",
          path: ["metadata"],
          message: `reserved metadata keys: ${[...RESERVED_METADATA_KEYS].join(", ")}`,
        });
      }
      let size = 0;
      try {
        size = JSON.stringify(value.metadata).length;
      } catch {
        ctx.addIssue({ code: "custom", path: ["metadata"], message: "metadata must be JSON-serializable" });
      }
      if (size > MAX_METADATA_BYTES) {
        ctx.addIssue({
          code: "custom",
          path: ["metadata"],
          message: `metadata must serialize to at most ${MAX_METADATA_BYTES} bytes`,
        });
      }
      if (jsonDepth(value.metadata) > MAX_METADATA_DEPTH) {
        ctx.addIssue({
          code: "custom",
          path: ["metadata"],
          message: `metadata must be at most ${MAX_METADATA_DEPTH} levels deep`,
        });
      }
    }
  });

export type EventInput = z.infer<typeof eventInputSchema>;

export type IngestResult = {
  id: string;
  duplicate: boolean;
  costUsd: number;
  pricingVersion: number;
  model: string;
  provider: string;
  occurredAt: string;
  breakdown: CostBreakdown | null;
};

export class IngestionError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(message: string, code: string, status = 400, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function sanitizeSegment(value: string, fallback: string): string {
  const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 60) || fallback;
}

export function buildDedupeHash(ctx: ApiKeyContext, input: EventInput, occurredAt: Date): string {
  if (input.idempotencyKey) return `idem:${sha256(`${ctx.orgId}|${ctx.apiKeyId}|${input.idempotencyKey}`)}`;
  if (input.requestId) return `req:${sha256(`${ctx.orgId}|${ctx.apiKeyId}|${input.requestId}`)}`;
  return `fp:${sha256(
    JSON.stringify([
      ctx.orgId,
      ctx.apiKeyId,
      input.provider,
      input.model,
      input.inputTokens,
      input.outputTokens,
      input.cachedInputTokens,
      input.cacheWriteTokens,
      input.reasoningTokens,
      occurredAt.toISOString(),
      input.feature ?? "",
    ]),
  )}`;
}

export async function ingestEvent(
  db: AppDb,
  ctx: ApiKeyContext,
  raw: unknown,
): Promise<IngestResult> {
  const parsed = eventInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new IngestionError("Event payload failed validation", "validation_error", 422, parsed.error.flatten());
  }
  const input = parsed.data;
  if (input.provider === "mock" && !communityConfig().mockProviderEnabled) {
    throw new IngestionError(
      "The local mock provider is disabled on this deployment. Set TOKENBURN_MOCK_PROVIDER=true to ingest synthetic mock events.",
      "mock_disabled",
      400,
    );
  }
  // Mock traffic is synthetic by definition, regardless of what the caller claims.
  const usageSource = input.provider === "mock" ? "synthetic" : input.usageSource;
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  if (Number.isNaN(occurredAt.getTime())) {
    throw new IngestionError("occurredAt is not a valid timestamp", "invalid_timestamp", 422);
  }
  if (occurredAt.getTime() > Date.now() + 5 * 60_000) {
    throw new IngestionError("occurredAt cannot be more than 5 minutes in the future", "future_timestamp", 422);
  }

  const environment = resolveEnvironment(ctx, input.environment);

  const adapter = getAdapter(input.provider);
  const model = adapter ? adapter.normalizeModel(input.model) : input.model;
  const pricing = await resolvePricing(db, input.provider, model, occurredAt);
  if (!pricing) {
    const missing = await explainMissingPricing(db, input.provider, model, occurredAt);
    throw new IngestionError(
      `No billable pricing entry for ${input.provider}/${model} at ${occurredAt.toISOString()} (${missing.reason}).`,
      "pricing_missing",
      422,
      { provider: input.provider, model, reason: missing.reason, hint: missing.hint },
    );
  }

  const cachedInputTokens = Math.min(input.cachedInputTokens, input.inputTokens);
  const { costUsd, breakdown } = computeCost(pricing, {
    inputTokens: input.inputTokens,
    cachedInputTokens,
    cacheWriteTokens: input.cacheWriteTokens,
    outputTokens: input.outputTokens,
    reasoningTokens: input.reasoningTokens,
  });

  const dedupeHash = buildDedupeHash(ctx, input, occurredAt);
  const promptHash =
    input.promptHash ?? (input.promptText ? `sha256:${sha256(input.promptText)}` : null);

  const inserted = await db
    .insert(usageEvents)
    .values({
      orgId: ctx.orgId,
      projectId: ctx.projectId,
      environment,
      feature: sanitizeSegment(input.feature ?? "unnamed", "unnamed"),
      provider: input.provider,
      model,
      pricingId: pricing.id,
      apiKeyId: ctx.apiKeyId,
      requestId: input.requestId ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      dedupeHash,
      promptHash,
      endpoint: input.endpoint ?? null,
      inputTokens: input.inputTokens,
      cachedInputTokens,
      cacheWriteTokens: input.cacheWriteTokens,
      outputTokens: input.outputTokens,
      reasoningTokens: input.reasoningTokens,
      latencyMs: input.latencyMs,
      statusCode: input.statusCode,
      costUsd: costUsd.toFixed(6),
      costBreakdown: { ...breakdown, pricingVersion: pricing.version },
      occurredAt,
      usageSource,
      isSynthetic: usageSource === "synthetic",
      tags: input.tags ?? null,
      metadata: {
        ...(input.metadata ?? {}),
        ...(input.promptText ? { promptChars: input.promptText.length } : {}),
      },
    })
    .onConflictDoNothing({ target: [usageEvents.orgId, usageEvents.dedupeHash] })
    .returning({ id: usageEvents.id });

  if (inserted.length === 0) {
    const existing = await db
      .select({ id: usageEvents.id, costUsd: usageEvents.costUsd, occurredAt: usageEvents.occurredAt })
      .from(usageEvents)
      .where(and(eq(usageEvents.orgId, ctx.orgId), eq(usageEvents.dedupeHash, dedupeHash)))
      .limit(1);
    const row = existing[0];
    return {
      id: row?.id ?? "",
      duplicate: true,
      costUsd: row ? Number(row.costUsd) : costUsd,
      pricingVersion: pricing.version,
      model,
      provider: input.provider,
      occurredAt: (row?.occurredAt ?? occurredAt).toISOString(),
      breakdown: null,
    };
  }

  await evaluateGovernance(db, ctx.orgId);

  return {
    id: inserted[0]!.id,
    duplicate: false,
    costUsd,
    pricingVersion: pricing.version,
    model,
    provider: input.provider,
    occurredAt: occurredAt.toISOString(),
    breakdown: { ...breakdown, pricingVersion: pricing.version },
  };
}
