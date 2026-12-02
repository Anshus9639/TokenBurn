import { and, asc, desc, eq, gt, isNull, lt, lte, ne, or } from "drizzle-orm";
import type { AppDb } from "@/lib/db/client";
import { modelPricing, type PricingStatus } from "@/lib/db/schema";
import type { PricingLike } from "@/lib/pricing";
import { getAdapter } from "@/lib/providers";
import { MOCK_PRICING_CATALOG } from "@/lib/providers/mock";
import { PRICING_CATALOG, type CatalogSeed } from "@/lib/pricing";
import { communityConfig } from "@/lib/community/config";

export type PricingRecord = PricingLike & {
  id: string;
  version: number;
  effectiveFrom: Date;
  supersededAt: Date | null;
  source: string;
  sourceUrl: string | null;
  verified: boolean;
  verifiedAt: Date | null;
  status: PricingStatus;
  publishedAt: Date | null;
  publishedBy: string | null;
  notes: string | null;
};

function numeric(value: string | number | null): number {
  if (value === null) return 0;
  return typeof value === "number" ? value : Number(value);
}

export function toPricingRecord(row: typeof modelPricing.$inferSelect): PricingRecord {
  return {
    id: row.id,
    provider: row.provider,
    model: row.model,
    displayName: row.displayName,
    inputPerM: numeric(row.inputPerM),
    cachedInputPerM: numeric(row.cachedInputPerM),
    outputPerM: numeric(row.outputPerM),
    cacheWritePerM: row.cacheWritePerM === null ? null : numeric(row.cacheWritePerM),
    category: row.category,
    qualityScore: row.qualityScore,
    typicalLatencyMs: row.typicalLatencyMs,
    contextWindow: row.contextWindow,
    maxOutput: row.maxOutput,
    version: row.version,
    effectiveFrom: row.effectiveFrom,
    supersededAt: row.supersededAt,
    source: row.source,
    sourceUrl: row.sourceUrl,
    verified: row.verified,
    verifiedAt: row.verifiedAt,
    status: row.status as PricingStatus,
    publishedAt: row.publishedAt,
    publishedBy: row.publishedBy,
    notes: row.notes,
  };
}

/**
 * Cost-engine lookup. Draft rows are never billable; retired rows still price historical events
 * that occurred before their retirement instant. A null result means the usage is explicitly
 * unpriced rather than silently costing zero.
 */
export async function resolvePricing(
  db: AppDb,
  provider: string,
  rawModel: string,
  at: Date,
): Promise<PricingRecord | null> {
  // Mock fixtures are inert unless the operator explicitly enabled the mock provider.
  if (provider === "mock" && !communityConfig().mockProviderEnabled) return null;
  const adapter = getAdapter(provider);
  const candidates = new Set<string>([rawModel]);
  if (adapter) candidates.add(adapter.normalizeModel(rawModel));

  for (const model of candidates) {
    const rows = await db
      .select()
      .from(modelPricing)
      .where(
        and(
          eq(modelPricing.provider, provider),
          eq(modelPricing.model, model),
          ne(modelPricing.status, "draft"),
          lte(modelPricing.effectiveFrom, at),
          or(isNull(modelPricing.supersededAt), gt(modelPricing.supersededAt, at)),
        ),
      )
      .orderBy(desc(modelPricing.effectiveFrom), desc(modelPricing.version))
      .limit(1);
    if (rows[0]) return toPricingRecord(rows[0]);
  }
  return null;
}

export async function getActiveCatalog(db: AppDb, at = new Date()): Promise<PricingRecord[]> {
  const rows = await db
    .select()
    .from(modelPricing)
    .where(
      and(
        lte(modelPricing.effectiveFrom, at),
        or(isNull(modelPricing.supersededAt), gt(modelPricing.supersededAt, at)),
        eq(modelPricing.status, "published"),
      ),
    )
    .orderBy(asc(modelPricing.provider), desc(modelPricing.qualityScore));
  const includeMock = communityConfig().mockProviderEnabled;
  return rows
    .filter((row) => includeMock || row.provider !== "mock")
    .map(toPricingRecord);
}

export async function getPricingHistory(db: AppDb, provider?: string, model?: string) {
  const conditions = [];
  if (provider) conditions.push(eq(modelPricing.provider, provider));
  if (model) conditions.push(eq(modelPricing.model, model));
  const rows = await db
    .select()
    .from(modelPricing)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(modelPricing.effectiveFrom), asc(modelPricing.provider), asc(modelPricing.model));
  return rows.map(toPricingRecord);
}

/**
 * Applies catalog seeds that are not yet present. Existing rows are never rewritten: a new seed
 * version supersedes the previous version from its effective date, and a retirement seed flips
 * published rows to retired while keeping their rates for historical re-costing.
 */
export async function ensureCatalogRows(db: AppDb, at = new Date()): Promise<number> {
  let applied = 0;
  const seeds = communityConfig().mockProviderEnabled
    ? [...PRICING_CATALOG, ...MOCK_PRICING_CATALOG]
    : PRICING_CATALOG;
  for (const seed of seeds) {
    if (seed.retirement) {
      const retiredAt = new Date(seed.retirement);
      const retired = await db
        .update(modelPricing)
        .set({ status: "retired", isActive: false, supersededAt: retiredAt })
        .where(
          and(
            eq(modelPricing.provider, seed.provider),
            eq(modelPricing.model, seed.model),
            eq(modelPricing.status, "published"),
            isNull(modelPricing.supersededAt),
          ),
        )
        .returning({ id: modelPricing.id });
      applied += retired.length;
      continue;
    }

    const version = seed.version ?? 1;
    const present = await db
      .select({ id: modelPricing.id })
      .from(modelPricing)
      .where(
        and(
          eq(modelPricing.provider, seed.provider),
          eq(modelPricing.model, seed.model),
          eq(modelPricing.version, version),
        ),
      )
      .limit(1);
    if (present.length) continue;

    const effectiveFrom = seed.effectiveFrom ? new Date(seed.effectiveFrom) : at;
    await db.transaction(async (tx) => {
      await tx
        .update(modelPricing)
        .set({ supersededAt: effectiveFrom, isActive: false })
        .where(
          and(
            eq(modelPricing.provider, seed.provider),
            eq(modelPricing.model, seed.model),
            lt(modelPricing.version, version),
            lte(modelPricing.effectiveFrom, effectiveFrom),
            isNull(modelPricing.supersededAt),
          ),
        );
      await tx.insert(modelPricing).values(catalogSeedToRow(seed, version, effectiveFrom)).onConflictDoNothing();
    });
    applied++;
  }
  return applied;
}

export function catalogSeedToRow(seed: CatalogSeed, version: number, effectiveFrom: Date) {
  const verified = seed.verified === true && Boolean(seed.sourceUrl);
  const sourceNote = verified
    ? null
    : "Unverified list-price estimate — confirm on the provider pricing page before relying on it financially.";
  return {
    provider: seed.provider,
    model: seed.model,
    displayName: seed.displayName,
    family: seed.family,
    category: seed.category,
    inputPerM: seed.inputPerM.toFixed(4),
    cachedInputPerM: seed.cachedInputPerM.toFixed(4),
    outputPerM: seed.outputPerM.toFixed(4),
    cacheWritePerM: seed.cacheWritePerM === null ? null : seed.cacheWritePerM.toFixed(4),
    contextWindow: seed.contextWindow,
    maxOutput: seed.maxOutput,
    qualityScore: seed.qualityScore,
    typicalLatencyMs: seed.typicalLatencyMs,
    version,
    effectiveFrom,
    source: seed.source ?? (verified ? "provider-pricing-page" : "seed-estimate"),
    sourceUrl: seed.sourceUrl ?? null,
    verified,
    verifiedAt: verified ? new Date(seed.verifiedAt ?? effectiveFrom) : null,
    status: "published",
    publishedAt: effectiveFrom,
    publishedBy: verified ? "catalog-verification" : "seed-catalog",
    notes: [sourceNote, seed.notes].filter(Boolean).join(" ") || null,
    isActive: true,
  };
}

export class PricingError extends Error {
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

export type PricingActor = { email: string };

export type PricingDraftInput = {
  provider: string;
  model: string;
  displayName: string;
  family?: string | null;
  category?: string;
  inputPerM: number;
  cachedInputPerM: number;
  outputPerM: number;
  cacheWritePerM?: number | null;
  contextWindow: number;
  maxOutput: number;
  qualityScore: number;
  typicalLatencyMs: number;
  effectiveFrom: Date;
  sourceUrl: string;
  verified: boolean;
  notes?: string | null;
};

function assertRate(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0 || value > 10_000) {
    throw new PricingError(`${label} must be a non-negative rate per 1M tokens.`, "invalid_rate", 422);
  }
}

function assertSourceUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PricingError("A source URL is required so every published rate is traceable.", "invalid_source_url", 422);
  }
  if (url.protocol !== "https:") {
    throw new PricingError("The pricing source URL must use https.", "invalid_source_url", 422);
  }
  return url.toString();
}

/**
 * Creates a draft price version. Drafts are invisible to billing, routing and the public catalog
 * until an admin publishes them.
 */
export async function createPricingDraft(db: AppDb, input: PricingDraftInput, actor: PricingActor) {
  const provider = input.provider.trim().toLowerCase();
  const model = input.model.trim();
  const displayName = input.displayName.trim();
  if (!provider || !model || !displayName) {
    throw new PricingError("Provider, model id and display name are required.", "invalid_input", 422);
  }
  assertRate(input.inputPerM, "Input rate");
  assertRate(input.cachedInputPerM, "Cached input rate");
  assertRate(input.outputPerM, "Output rate");
  if (input.cacheWritePerM !== null && input.cacheWritePerM !== undefined) {
    assertRate(input.cacheWritePerM, "Cache write rate");
  }
  if (!Number.isFinite(input.effectiveFrom.getTime())) {
    throw new PricingError("Effective date is invalid.", "invalid_effective_date", 422);
  }
  const sourceUrl = assertSourceUrl(input.sourceUrl);

  const latest = await db
    .select({ version: modelPricing.version, effectiveFrom: modelPricing.effectiveFrom, status: modelPricing.status })
    .from(modelPricing)
    .where(and(eq(modelPricing.provider, provider), eq(modelPricing.model, model)))
    .orderBy(desc(modelPricing.version))
    .limit(1);
  const latestRow = latest[0];
  if (latestRow && latestRow.status !== "draft" && input.effectiveFrom.getTime() < latestRow.effectiveFrom.getTime()) {
    throw new PricingError(
      `Version ${latestRow.version} is already effective from ${latestRow.effectiveFrom.toISOString()}. A new version cannot start earlier.`,
      "effective_date_in_past",
      422,
    );
  }

  const [row] = await db
    .insert(modelPricing)
    .values({
      provider,
      model,
      displayName,
      family: input.family?.trim() || null,
      category: input.category?.trim() || "mid",
      inputPerM: input.inputPerM.toFixed(4),
      cachedInputPerM: input.cachedInputPerM.toFixed(4),
      outputPerM: input.outputPerM.toFixed(4),
      cacheWritePerM: input.cacheWritePerM == null ? null : input.cacheWritePerM.toFixed(4),
      contextWindow: Math.max(1, Math.round(input.contextWindow)),
      maxOutput: Math.max(0, Math.round(input.maxOutput)),
      qualityScore: Math.max(0, Math.min(100, Math.round(input.qualityScore))),
      typicalLatencyMs: Math.max(1, Math.round(input.typicalLatencyMs)),
      version: (latestRow?.version ?? 0) + 1,
      effectiveFrom: input.effectiveFrom,
      source: "admin-draft",
      sourceUrl,
      verified: input.verified,
      verifiedAt: null,
      status: "draft",
      publishedAt: null,
      publishedBy: null,
      notes: [input.notes?.trim(), `Drafted by ${actor.email}.`].filter(Boolean).join(" ") || null,
      isActive: false,
    })
    .returning();
  return toPricingRecord(row!);
}

/** Publishes a draft and supersedes the previous published version from the draft's effective date. */
export async function publishPricingVersion(db: AppDb, id: string, actor: PricingActor) {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(modelPricing).where(eq(modelPricing.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw new PricingError("Pricing version not found.", "not_found", 404);
    if (row.status === "published") throw new PricingError("That version is already published.", "already_published", 409);
    if (row.status === "retired") throw new PricingError("Retired versions cannot be republished; create a new draft.", "retired", 409);
    if (!row.sourceUrl || !row.sourceUrl.startsWith("https://")) {
      throw new PricingError("A published version needs an https source URL.", "invalid_source_url", 422);
    }

    const publishedAt = new Date();
    await tx
      .update(modelPricing)
      .set({ supersededAt: row.effectiveFrom, isActive: false })
      .where(
        and(
          eq(modelPricing.provider, row.provider),
          eq(modelPricing.model, row.model),
          eq(modelPricing.status, "published"),
          ne(modelPricing.id, row.id),
          isNull(modelPricing.supersededAt),
          lte(modelPricing.effectiveFrom, row.effectiveFrom),
        ),
      );

    const [updated] = await tx
      .update(modelPricing)
      .set({
        status: "published",
        isActive: true,
        publishedAt,
        publishedBy: actor.email,
        verifiedAt: row.verified ? publishedAt : null,
      })
      .where(eq(modelPricing.id, row.id))
      .returning();
    return toPricingRecord(updated!);
  });
}

/** Removes a version from routing and new billing without deleting its rates or history. */
export async function retirePricingVersion(db: AppDb, id: string, actor: PricingActor) {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(modelPricing).where(eq(modelPricing.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw new PricingError("Pricing version not found.", "not_found", 404);
    if (row.status === "draft") {
      throw new PricingError("Drafts are not published; there is nothing to retire.", "draft", 409);
    }
    if (row.status === "retired") throw new PricingError("That version is already retired.", "already_retired", 409);

    const retiredAt = new Date();
    const [updated] = await tx
      .update(modelPricing)
      .set({
        status: "retired",
        isActive: false,
        supersededAt: row.supersededAt ?? retiredAt,
        notes: [row.notes, `Retired by ${actor.email} on ${retiredAt.toISOString()}.`].filter(Boolean).join("\n"),
      })
      .where(eq(modelPricing.id, row.id))
      .returning();
    return toPricingRecord(updated!);
  });
}

/**
 * Explains why a usage event cannot be priced so ingestion can say "unpriced" explicitly instead
 * of guessing a rate.
 */
export async function explainMissingPricing(db: AppDb, provider: string, model: string, at: Date) {
  const rows = await db
    .select({
      status: modelPricing.status,
      version: modelPricing.version,
      effectiveFrom: modelPricing.effectiveFrom,
    })
    .from(modelPricing)
    .where(and(eq(modelPricing.provider, provider), eq(modelPricing.model, model)))
    .orderBy(desc(modelPricing.version));

  if (rows.length === 0) {
    return {
      reason: "no_pricing_version",
      hint: "No pricing version exists for this model. Create and publish one in Settings → Pricing catalog.",
    };
  }
  if (rows.some((row) => row.status === "draft")) {
    return {
      reason: "draft_only",
      hint: "A draft pricing version exists but is not published, so it is not billable yet. Publish it in Settings → Pricing catalog.",
    };
  }
  if (rows.every((row) => row.status === "retired")) {
    return {
      reason: "retired",
      hint: "All pricing versions for this model are retired. Publish a current version if the provider has a public rate.",
    };
  }
  const next = rows
    .filter((row) => row.status === "published" && row.effectiveFrom.getTime() > at.getTime())
    .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())[0];
  if (next) {
    return {
      reason: "not_yet_effective",
      hint: `Version ${next.version} is published but only effective from ${next.effectiveFrom.toISOString()}.`,
    };
  }
  return {
    reason: "no_pricing_version",
    hint: "No pricing version covers this timestamp. Check the effective dates in Settings → Pricing catalog.",
  };
}
