# TokenBurn HTTP API

TokenBurn exposes a small, OpenAI-compatible HTTP API for ingestion, routing and reporting.
Everything is server-priced: clients send tokens or prompts, never costs.

- **Base URL** — `http://localhost:3000/api/v1` in local development, or the origin of your
  self-hosted deployment.
- **Auth** — every endpoint except `GET /health` requires an API key issued in
  **Projects → API keys**:

  ```http
  Authorization: Bearer tb_live_xxxxxxxxxxxxxxxxxxxxxxxx
  ```

  Keys are scoped to one project and rate-limited per key. The key is shown once; only a hash is stored.
- **Content type** — `application/json` for every request body.
- **Errors** — JSON `{ "error": { "message", "type", "code", "param", "request_id" } }` with a matching HTTP status.
- **Rate limits** — responses include the remaining quota headers. Exceeding a limit returns `429`.

Machine-readable schema: [`openapi.yaml`](./openapi.yaml).

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/events` | Record one normalized usage event or a batch of up to 100. |
| `GET` | `/events` | List the most recent events for the authenticated project. |
| `POST` | `/chat/completions` | OpenAI-compatible routed completion (streaming supported). |
| `POST` | `/route` | Preflight: return a routing decision without calling a provider. |
| `GET` | `/usage` | Aggregated cost/token/latency totals and groups for a date range. |
| `GET` | `/models` | Active pricing catalog, including a per-model pricing version. |
| `GET` | `/health` | Dependency and pricing health. No key required. |

## `POST /events`

Use this when you call a provider directly (or use another SDK) and want TokenBurn to price and
attribute the call. Token counts are required; cost is computed from the active catalog.

```bash
curl -X POST http://localhost:3000/api/v1/events \
  -H "Authorization: Bearer $TOKENBURN_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "provider": "openai",
    "model": "gpt-4.1-mini",
    "feature": "support-reply",
    "environment": "production",
    "inputTokens": 1240,
    "cachedInputTokens": 200,
    "outputTokens": 318,
    "latencyMs": 940,
    "requestId": "req_abc123",
    "usageSource": "provider_reported"
  }'
```

Fields:

| Field | Required | Notes |
| --- | --- | --- |
| `provider` | yes | `openai`, `anthropic`, `gemini`, `groq`, `mistral`, or `mock`. |
| `model` | yes | Model id in the active catalog (`GET /models`). |
| `inputTokens` | yes | Total prompt tokens, including cached tokens. |
| `outputTokens` | no | Defaults to `0`. |
| `cachedInputTokens` | no | Subset of `inputTokens` billed at the cached rate. |
| `cacheWriteTokens` | no | Tokens written to a provider cache. |
| `reasoningTokens` | no | Billed reasoning tokens. |
| `usageSource` | no | `provider_reported` (default), `estimated`, `reconciled` or `synthetic`. |
| `feature` / `environment` | no | Attribution dimensions used by analytics and budgets. |
| `requestId` | no | Used for de-duplication when `idempotencyKey` is absent. |
| `idempotencyKey` | no | Retries with the same key are accepted once. |
| `occurredAt` | no | ISO timestamp with offset; defaults to now. |
| `promptHash` | no | Optional hash; raw prompt text is never required. |
| `tags` | no | Up to 32 string pairs; keys ≤64 and values ≤256 characters. |
| `metadata` | no | Up to 64 keys, 8 KB of JSON, 4 levels deep. `promptChars` is reserved. Never send prompts, secrets or personal data. |

`promptText` is accepted for compatibility but only its length (as `promptChars`) and an optional
hash are stored; the text itself is not persisted. Keep free-form metadata small and non-sensitive.

Responses are `201` for new events and `200` with `duplicate: true` for retries. Batch requests use
`{ "events": [...] }` (or a bare array) and return per-item results:

```json
{ "data": [{ "index": 0, "ok": true, "id": "…", "costUsd": 0.000284 }], "accepted": 1, "duplicates": 0, "rejected": 0 }
```

### Synthetic and mock usage

`provider: "mock"` is accepted only when the deployment runs with `TOKENBURN_MOCK_PROVIDER=true`.
Mock events are always stored with `usageSource = synthetic` and `is_synthetic = true`, regardless
of the value sent, and mock pricing is never marked verified. The API and UI label these rows so
they can be excluded from reconciliation.

## `GET /events`

Returns the latest events for the authenticated project.

| Query | Default | Notes |
| --- | --- | --- |
| `limit` | `20` | Clamped to `1–100`. |

```json
{
  "data": [
    {
      "id": "ue_…",
      "feature": "support-reply",
      "environment": "production",
      "provider": "openai",
      "model": "gpt-4.1-mini",
      "inputTokens": 1240,
      "cachedInputTokens": 200,
      "outputTokens": 318,
      "latencyMs": 940,
      "statusCode": 200,
      "costUsd": 0.000284,
      "usageSource": "provider_reported",
      "isSynthetic": false,
      "occurredAt": "2026-01-01T12:00:00.000Z"
    }
  ],
  "project": { "id": "prj_…", "name": "Support", "slug": "support" }
}
```

The CSV export (`GET /api/export/usage`) includes both `usage_source` and `is_synthetic`, so estimated
and synthetic rows can be excluded from reconciliation.

## `POST /chat/completions`

OpenAI-shaped request. Point an OpenAI SDK at `…/api/v1` and keep using chat completions:

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://localhost:3000/api/v1",
    api_key="tb_live_…",
)

response = client.chat.completions.create(
    model="openai/gpt-4.1-mini",           # explicit model = manual routing
    messages=[{"role": "user", "content": "Summarize this ticket."}],
    extra_body={"tokenburn": {"feature": "support-reply", "baselineModel": "openai/gpt-4.1"}},
)
```

Supported body fields mirror the OpenAI chat API: `model`, `messages`, `temperature`, `top_p`,
`max_tokens` / `max_completion_tokens`, `stop`, `stream`, `response_format`, `tools`,
`tool_choice`, `seed`, `presence_penalty`, `frequency_penalty`, `user`, `n` (must be `1`).
Unknown fields are ignored.

### Routing modes

| Model value | Behavior |
| --- | --- |
| `openai/gpt-4.1-mini` | **Manual** — the exact model is used; no silent substitution. |
| `auto` | **Automatic** — picks a model from the active policy's candidates. |
| `recommend` | **Recommendation** — returns a decision without calling a provider. |

You can also pass `tokenburn.mode`, `tokenburn.strategy` (`lowest_cost`, `best_quality`,
`lowest_latency`, `balanced`, `custom`), `tokenburn.feature`, `tokenburn.environment` and
`tokenburn.baselineModel`. Headers `x-tokenburn-mode` and `x-tokenburn-strategy` override the body.

Organization allow/block lists, quality floors, context limits and hard budgets always apply.

### Response metadata

Every response includes:

| Header | Meaning |
| --- | --- |
| `x-tokenburn-request-id` | Gateway request id, also stored in the audit trail. |
| `x-tokenburn-model` | `provider/model` actually called. |
| `x-tokenburn-mode`, `x-tokenburn-strategy` | Routing decision used. |
| `x-tokenburn-usage-source` | `provider_reported`, `estimated` or `synthetic`. |
| `x-tokenburn-cost-usd` | Server-computed cost. |
| `x-tokenburn-realized-savings-usd` | Present only for provider-reported usage with a baseline. |
| `x-tokenburn-synthetic` | `true` for mock completions. |
| `x-tokenburn-streamed` | `true` for SSE responses. |

and a `tokenburn` object in JSON bodies:

```json
{
  "id": "chatcmpl-…",
  "object": "chat.completion",
  "model": "gpt-4.1-mini",
  "choices": [{ "index": 0, "message": { "role": "assistant", "content": "…" }, "finish_reason": "stop" }],
  "usage": { "prompt_tokens": 1240, "completion_tokens": 318, "total_tokens": 1558 },
  "tokenburn": {
    "gatewayRequestId": "gw_…",
    "mode": "manual",
    "strategy": "custom",
    "selectedModel": "openai/gpt-4.1-mini",
    "usageSource": "provider_reported",
    "estimatedSavingsUsd": 0.0009,
    "realizedSavingsUsd": 0.0008,
    "fallbackUsed": false,
    "synthetic": false
  }
}
```

Streaming responses are Server-Sent Events in OpenAI's `data: {...}` / `data: [DONE]` format, with
usage recorded after the stream completes.

### Mock provider example

```bash
curl -X POST http://localhost:3000/api/v1/chat/completions \
  -H "Authorization: Bearer $TOKENBURN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"mock/echo-small","messages":[{"role":"user","content":"hello"}]}'
```

The reply is deterministic, `x-tokenburn-synthetic: true` is set, and `tokenburn.mock` explains the
provenance. Mock models are never chosen by `auto` or `recommend`.

## `POST /route`

Returns a routing decision (selected model, candidate order, exclusions, estimates) without
calling a provider.

```bash
curl -X POST http://localhost:3000/api/v1/route \
  -H "Authorization: Bearer $TOKENBURN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","feature":"support-reply","inputTokens":1200,"outputTokens":300}'
```

## `GET /usage`

Aggregates the authenticated project's usage.

| Query | Notes |
| --- | --- |
| `from`, `to` | ISO dates. Default: last 30 days. Maximum range: 366 days. |
| `groupBy` | `day` (default), `feature`, `model`, `environment`. |
| `feature`, `environment`, `provider`, `model` | Optional equality filters. |

```json
{
  "project": { "id": "prj_…", "name": "Support", "slug": "support" },
  "range": { "from": "2026-01-01T00:00:00.000Z", "to": "2026-01-31T00:00:00.000Z" },
  "totals": {
    "costUsd": 12.4,
    "requests": 840,
    "inputTokens": 1200000,
    "cachedInputTokens": 300000,
    "outputTokens": 220000,
    "errorRate": 0.012,
    "avgLatencyMs": 780,
    "syntheticRequests": 3
  },
  "groupBy": "day",
  "groups": [{ "key": "2026-01-01", "costUsd": 0.42, "requests": 31, "inputTokens": 41000, "outputTokens": 7200 }]
}
```

`syntheticRequests > 0` means some totals include mock or fixture rows. They remain individually
labelled in the event store and in CSV exports (`is_synthetic` column).

## `GET /models`

Returns the active pricing catalog. `pricingVerified` is `false` for estimates and always `false`
for mock fixtures; `synthetic: true` marks mock rows explicitly.

## `GET /health`

No authentication. Reports database connectivity (`database: "reachable"`, `databaseBackend`),
rate-limit backend, active/verified pricing counts and `mockProviderEnabled`. Use it for container
health checks. The `version` field is read from the running `package.json`.

## License

This guide is documentation prose and is licensed under **AGPL-3.0-only**, the same as the TokenBurn
application. The OpenAPI specification at [`openapi.yaml`](./openapi.yaml) is **Apache-2.0** so it can
be reused by SDKs and integrations. See [`../NOTICE`](../NOTICE) and [`licensing.md`](./licensing.md).
