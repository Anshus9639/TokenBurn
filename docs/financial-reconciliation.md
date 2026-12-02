# Financial reconciliation — verified prices, catalog trust and the publish workflow

Status as of 2026-12-01 (2.4). This document separates **verified list prices** (read from a
provider pricing page, with the URL and verification date stored on the row) from
**unverified estimates** (the remaining seed data), documents the draft → publish → retire
workflow, and records what is still not reconciled against a real invoice.

Real invoice comparison (provider billing export vs `usage_events` totals) has **not** been
executed: no billing records were supplied for the beta environment. That step remains open
and must not be claimed as verified.

## How costs are calculated

`computeCost` (`lib/pricing.ts`) prices each token class separately and rounds to six
decimals:

- uncached input × `inputPerM`
- cached input × `cachedInputPerM`
- cache write × `cacheWritePerM` (falls back to 1.25 × `inputPerM` when the catalog has no
  cache-write rate)
- output × `outputPerM`
- reasoning tokens × `outputPerM`

Prices are per 1M tokens. Rows are never updated in place. `resolvePricing`
(`lib/pricing-db.ts`) selects the version whose `effectiveFrom` is on or before the event
time and whose `supersededAt` is null or in the future, ignores `draft` rows, and still
prices historical events from `retired` rows when the event predates the retirement. A
usage event with no billable row is rejected with `422 pricing_missing` and a reason
(`no_pricing_version`, `draft_only`, `retired`, `not_yet_effective`) — it is never costed at
zero. Verified by `tests/cost-engine.test.ts` and `tests/pricing-workflow.test.ts`.

## Catalog trust model

`model_pricing` rows carry:

| Column | Meaning |
| --- | --- |
| `status` | `draft`, `published` or `retired`. Only published rows in their effective window are billable and routable. |
| `verified` / `verified_at` | True only when the rates were read from the provider's own pricing page on that date. |
| `source_url` | The provider page the rates came from (https only for admin-published versions). |
| `version`, `effective_from`, `superseded_at` | Version chain; a new version supersedes the previous one from its effective date without deleting it. |
| `published_at` / `published_by` | Provenance of the publication. |

Workflow (Settings → Pricing catalog), restricted to `manage_pricing` (admin/owner) and
audited (`pricing.draft_created`, `pricing.published`, `pricing.retired`):

1. **Draft** — entered with a source URL and optional "verified" flag. Drafts are invisible
   to billing, routing and `/api/v1/models`.
2. **Publish** — validates the https source, sets `published_*`, and supersedes other
   published versions of the same model from the draft's effective date.
3. **Retire** — removes a version from the active catalog; its rates stay queryable for
   historical re-costing. Usage after retirement is unpriced until a current version is
   published.

The seed catalog (`ensureCatalogRows`, applied on every database initialisation) only
inserts missing versions and retirements. Unverified seeds are stored with source
`seed-estimate` and a note that they are estimates; verified seeds use
`provider-pricing-page`. Estimates are labelled "Estimate" in the UI and in
`/api/v1/models` (`pricingVerified: false`) and are never presented as verified financial
data.

## Verified prices (2026-12-01)

Read from the provider pages on 2026-12-01. All values are USD per 1M tokens.

| Provider / model | Input | Cached input | Output | Notes |
| --- | --- | --- | --- | --- |
| Gemini 3.8 Flash | 0.75 | 0.075 | 3.75 | Promotional through 2026-12-31; the page lists 1.50 / 0.15 / 7.50 from 2027-01-01 — publish that version before the change. |
| Gemini 3.5 Flash-Lite | 0.30 | 0.03 | 2.50 | Also the rerouting target for Gemini 2.5 Flash. |
| Gemini 3.1 Flash-Lite | 0.25 | 0.025 | 1.50 | Text/image/video; audio input (0.50) and audio caching (0.05) are not modelled separately. |
| Gemini 2.5 Pro | 1.25 | 0.125 | 10.00 | Prompts above 200k tokens bill higher and are not modelled. Deprecated 2026-12-01 (requests route to 3.8 Flash). |
| Gemini 2.5 Flash | 0.30 | 0.03 | 2.50 | Audio input (1.00) not modelled. Deprecated 2026-12-01 (routes to 3.5 Flash-Lite). |
| Gemini 2.5 Flash-Lite | 0.10 | 0.01 | 0.40 | Audio input (0.30) not modelled. |
| Groq GPT-OSS 120B | 0.33 | 0.33 | 0.71 | Production list. Groq publishes no cached-input rate, so cache reads bill at input. |
| Groq GPT-OSS 20B | 0.17 | 0.17 | 0.36 | Production list. Same cache-rate caveat. |
| Groq Qwen3.8 27B | 0.80 | 0.80 | 4.00 | Preview model for evaluation; may be discontinued at short notice. |

Sources: <https://aistudio.google.com/docs/pricing> (redirect target of the Google AI
pricing page) and <https://console.groq.com/docs/models>. Provider pages change without
notice; re-verify before relying on these as invoice-reconciled figures.

**Retired without a published rate:** Groq `llama-3.3-70b-versatile` and
`llama-3.1-8b-instant` are listed as Enterprise / Contact Sales, so no public list price
exists. They are retired from the catalog; earlier rows remain for historical re-costing.

## Earlier discrepancies and how they were resolved

The 2.3 audit (2026-11-25) compared the catalog against the provider pages. Resolution in
2.4:

| Finding | Resolution |
| --- | --- |
| Gemini 2.5 family cached-input rates were unverified estimates (0.31 / 0.075 / 0.025 vs catalog 0.125 / 0.03 / 0.01). | Published as **version 2** with the verified rates above (effective 2026-12-01). Version 1 is kept and still prices events before that date. |
| Gemini 2.5 availability changed (deprecation, rerouting). | Catalog notes record the deprecation and rerouting; current models (3.8 Flash, 3.5 / 3.1 Flash-Lite) are in the catalog with verified rates. Gateway verification and smoke tests use the new ids. |
| Groq prices could not be verified from the public page. | Verified from the Groq models page; three current models published as version 1. The two Llama models without public prices are retired. |
| Mistral Large catalog value ($2 / $6) differs from the newer published model ($0.5 / $1.5). | **Unresolved.** The remaining Mistral rows are unverified seed estimates (marked as such, never as verified). Do not present Mistral costs as invoice-reconciled. |
| OpenAI `gpt-4.1-nano`, `o4-mini` no longer listed; Anthropic ids mostly no longer listed. | **Unresolved.** OpenAI and Anthropic rows remain unverified seed estimates. |
| No publish flow existed in Settings → Pricing catalog. | Implemented (draft/publish/retire, admin-only, audited) and covered by `tests/pricing-workflow.test.ts`. |
| No explicit unpriced handling. | Ingestion rejects unpriced usage with a reason instead of costing zero; `/api/v1/health` reports the `reject_usage` policy and verified/active model counts. |

## What "realized savings" requires

`computeRealizedSavings` (`lib/gateway/savings.ts`) returns a value only when:

1. the usage source is `provider_reported` or `reconciled`, and
2. baseline pricing exists for the comparison model, and
3. the provider reported a non-zero token total.

Estimated usage and preflight projections are labelled estimated and never counted as
realized. Verified by `tests/cost-engine.test.ts` ("realized savings require
provider-reported usage and baseline pricing") and the gateway savings suite.

## Reproducing the checks

```bash
npm test                       # cost engine, pricing workflow, savings, verification suites (PGlite)
npx tsx scripts/pg-verify.ts   # full suite + ingest/dedupe/usage on real PostgreSQL
```

Provider prices: read the official pricing pages listed above and compare against
`PRICING_CATALOG` in `lib/pricing.ts`.
