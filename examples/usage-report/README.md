<!-- SPDX-License-Identifier: Apache-2.0 -->
# Usage report example

This is the smallest useful TokenBurn integration: send one usage event, read the project totals,
and see how provenance (synthetic, estimated, provider-reported) is labelled.

It uses Node.js 22+ and the built-in `fetch` only. There is no package install and no paid provider
key in the default mode.

## Before you run it

1. Start TokenBurn with the mock provider enabled:

   ```bash
   npm run init:docker -- --demo
   docker compose up -d --build
   ```

2. Complete `/setup` and create a project API key in **Projects → First Project → API keys**.
3. Export the URL and key:

   POSIX shell:

   ```bash
   export TOKENBURN_URL=http://localhost:3000
   export TOKENBURN_KEY=tb_live_YOUR_KEY
   ```

   PowerShell:

   ```powershell
   $env:TOKENBURN_URL = "http://localhost:3000"
   $env:TOKENBURN_KEY = "tb_live_YOUR_KEY"
   ```

## Default: synthetic mock event

```bash
node examples/usage-report/index.mjs
```

Expected shape on a fresh stack:

```text
Sending synthetic mock usage to http://localhost:3000
  feature=example-usage-report environment=production model=mock/echo-small
POST /api/v1/events -> 201
  id=ue_...
  cost=$0.000190 pricingVersion=1
  stored usageSource=synthetic isSynthetic=true
GET /api/v1/usage?groupBy=feature&feature=example-usage-report
  requests=1 syntheticRequests=1
  cost=$0.000190 inputTokens=1000 outputTokens=300

Mock usage is stored as synthetic. It is never provider-reported spend
and never counts toward realized savings.
```

The second run adds another event unless you reuse an idempotency key. The script prints a unique
key per run; see [Idempotency](#idempotency) below.

## Estimated usage without a provider call

Use this to see how estimated usage is labelled. It reports made-up token counts for an OpenAI
model but **does not call OpenAI**:

```bash
node examples/usage-report/index.mjs --estimated
```

Expected shape:

```text
Sending estimated OpenAI usage to http://localhost:3000
  feature=example-usage-report environment=production model=openai/gpt-4.1-mini
POST /api/v1/events -> 201
  cost=$0.000880 pricingVersion=...
  stored usageSource=estimated isSynthetic=false
GET /api/v1/usage?groupBy=feature&feature=example-usage-report
  requests=... syntheticRequests=1
  cost=$0.000880 inputTokens=1000 outputTokens=300

Estimated usage is labelled estimated. It is not provider-reported spend
and never counts toward realized savings.
```

`syntheticRequests` still reflects only the earlier mock rows. Estimated rows are not synthetic;
they are simply not eligible for realized savings.

Do not send `usageSource: "provider_reported"` unless a provider actually returned the token counts.
The label drives dashboards and savings calculations.

## Gateway: one mock completion

This exercises the OpenAI-compatible gateway instead of report-only ingestion:

```bash
node examples/usage-report/index.mjs --gateway
```

Expected shape:

```text
Calling the gateway at http://localhost:3000/api/v1/chat/completions with mock/echo-small
POST /api/v1/chat/completions -> 200
  x-tokenburn-request-id: gw_...
  x-tokenburn-model: mock/echo-small
  x-tokenburn-mode: manual
  x-tokenburn-usage-source: synthetic
  x-tokenburn-cost-usd: 0.000...
  x-tokenburn-synthetic: true
  reply: [TokenBurn mock · echo-small] Synthetic response. Echo: Hello from the TokenBurn usage-report example.
  note: Synthetic output from the local TokenBurn mock provider. ...
```

Use `TOKENBURN_GATEWAY_MODEL` to change the model. Real provider models such as
`openai/gpt-4.1-mini` require a provider key in **Settings → Providers** or an operator environment
variable such as `OPENAI_API_KEY`.

## Errors

The script prints the HTTP status, error code and `request_id` and exits non-zero. The most common
first-run errors:

| Response | Meaning | Fix |
| --- | --- | --- |
| `400 mock_disabled` | The mock provider is off. | Set `TOKENBURN_MOCK_PROVIDER=true` and restart, or use `--estimated`. |
| `401` | The API key is missing, wrong or revoked. | Create a new key in the project. |
| `422 pricing_missing` | The model is not in the active catalog. | Use `GET /api/v1/models` or publish pricing. |
| `429` | The project key is rate-limited. | Back off with jitter. |
| Network error | The stack is not running at `TOKENBURN_URL`. | `docker compose ps` and check the app logs. |

Set `TOKENBURN_DEBUG=1` to print validation details.

## Idempotency

`POST /api/v1/events` deduplicates on `idempotencyKey`, then `requestId`. Reusing the same key returns
`200` with `"duplicate": true` and does not double-count. The example generates a new key for each run
so the totals change. For a retry-safe integration, use your provider request id or a stable key per
logical call.

## What this example does not do

- It does not call a real provider.
- It does not send prompts, completions, credentials or personal data.
- It does not implement retries, batching or a queue. See
  [the integration guide](../../docs/integrations.md) for those patterns.
- It does not claim invoice-level reconciliation. See
  [pricing and provenance](../../docs/pricing-provenance.md).

## License

Apache-2.0. See [`../LICENSE`](../LICENSE).
