# Pricing and provenance

TokenBurn computes cost on the server from a versioned catalog. Clients send token counts, never
costs, and the amount stored with an event never changes retroactively.

## The catalog

Every `model_pricing` row has:

| Field | Meaning |
| --- | --- |
| `status` | `draft`, `published` or `retired`. Only published rows in their effective window are billable. |
| `verified` / `verified_at` | True only when the rates were read from the provider's own pricing page on that date. |
| `source_url` | Where the rates came from, when published by an operator. |
| `version`, `effective_from`, `superseded_at` | Version chain. New versions supersede old ones without deleting history. |

Workflow in **Settings → Pricing**: create a draft, publish it, or retire it. Drafts are invisible to
billing and routing. Retiring a row removes it from new usage but keeps it available for historical
re-costing. An event with no billable row is rejected with `422 pricing_missing`; it is never silently
costed at zero.

The seed catalog is applied on boot. Seeded rows that have not been verified are marked as estimates.
The same distinction is exposed by `GET /api/v1/models` (`pricingVerified`) and in the UI.

> No invoice-level reconciliation has been performed in this repository. Verified rates mean the
> list price came from the provider page, not that a real invoice was matched. See
> [financial-reconciliation.md](./financial-reconciliation.md).

## Usage provenance

The `usageSource` field describes where the token counts came from:

| Value | Meaning | Counts toward realized savings? |
| --- | --- | --- |
| `provider_reported` | The provider returned usage for this call. | Yes, if baseline pricing exists. |
| `reconciled` | The event was matched to a provider usage export or invoice. | Yes, if baseline pricing exists. |
| `estimated` | Token counts were approximated or projected. | No. |
| `synthetic` | Mock provider, fixture or demo data. | No. |

Mock-provider events are forced to `synthetic` and `is_synthetic = true`, even if the caller sends a
different label. Mock pricing rows are never verified.

## Cost calculation

`computeCost` prices token classes separately, per 1M tokens, and rounds to six decimals:

- uncached input at `inputPerM`
- cached input at `cachedInputPerM`
- cache writes at `cacheWritePerM` (falls back to `1.25 × inputPerM` when absent)
- output at `outputPerM`
- reasoning tokens at `outputPerM`

The event stores the cost, the breakdown and the pricing version used. Later catalog changes do not
rewrite it.

## What “savings” means

Realized savings are recorded only when usage is `provider_reported` or `reconciled`, baseline pricing
exists for the comparison model, and the provider reported non-zero tokens. Estimated usage and
preflight projections are labelled estimated and never counted as realized.

## Reading provenance in the API

- `GET /api/v1/usage` returns `syntheticRequests` in the totals.
- `GET /api/v1/events` returns each event with its source fields; CSV exports include
  `is_synthetic` and `usage_source`.
- Gateway responses expose `x-tokenburn-usage-source`, `x-tokenburn-cost-usd` and
  `x-tokenburn-synthetic` headers plus a `tokenburn` object.

## Related

- [Integration guide](./integrations.md)
- [Financial reconciliation](./financial-reconciliation.md)
- [Troubleshooting: pricing](./troubleshooting.md#pricing-and-reconciliation)
