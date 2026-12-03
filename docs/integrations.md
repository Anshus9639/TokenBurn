# Integrating an application

There are two ways to use TokenBurn:

1. **Report usage** — your app calls a provider directly, then sends the token counts to
   `POST /api/v1/events`. TokenBurn prices and attributes the call. This works with any provider or
   SDK.
2. **Route through the gateway** — point an OpenAI-compatible client at
   `POST /api/v1/chat/completions`. TokenBurn selects the model, calls the provider, records usage
   and returns the completion.

Both paths require a project API key. Create one in **Projects → a project → API keys → Create key**.
The key is shown once.

The runnable example in [`examples/usage-report`](../examples/usage-report) demonstrates both paths
without a paid provider key.

## Report usage from your app

Call the provider as usual, then send its reported usage:

```js
const TOKENBURN_URL = process.env.TOKENBURN_URL ?? "http://localhost:3000";
const TOKENBURN_KEY = process.env.TOKENBURN_KEY;

export async function reportUsage(providerResponse, { feature, environment = "production" }) {
  const usage = providerResponse.usage ?? {};
  const response = await fetch(`${TOKENBURN_URL}/api/v1/events`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKENBURN_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      provider: "openai",
      model: "gpt-4.1-mini",
      inputTokens: usage.prompt_tokens,
      cachedInputTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
      outputTokens: usage.completion_tokens ?? 0,
      feature,
      environment,
      requestId: providerResponse.id,
      idempotencyKey: providerResponse.id,
      usageSource: "provider_reported",
    }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = body.error ?? {};
    throw new Error(
      `TokenBurn ${response.status} ${error.code ?? "request_failed"}: ${error.message ?? "no message"}`,
    );
  }
  return response.json();
}
```

Important details:

- `inputTokens` includes cached tokens; `cachedInputTokens` is the subset billed at the cached rate.
- `model` must exist in the active catalog. Check `GET /api/v1/models`.
- Reuse one stable `idempotencyKey` (or `requestId`) when retrying the same provider call.
- Batch up to 100 events with `{ "events": [...] }` or a bare array.

### Python example

```python
import os
import requests

response = requests.post(
    f"{os.environ.get('TOKENBURN_URL', 'http://localhost:3000')}/api/v1/events",
    headers={"Authorization": f"Bearer {os.environ['TOKENBURN_KEY']}"},
    json={
        "provider": "anthropic",
        "model": "claude-sonnet-4",
        "inputTokens": 1240,
        "outputTokens": 318,
        "feature": "support-reply",
        "environment": "production",
        "usageSource": "provider_reported",
        "idempotencyKey": "req_abc123",
    },
    timeout=10,
)
response.raise_for_status()
print(response.json())
```

## Route through the OpenAI-compatible gateway

The gateway implements OpenAI **chat completions**. Point an OpenAI SDK at `/api/v1`:

```python
import os
from openai import OpenAI

client = OpenAI(
    base_url=f"{os.environ.get('TOKENBURN_URL', 'http://localhost:3000')}/api/v1",
    api_key=os.environ["TOKENBURN_KEY"],
)

raw = client.chat.completions.with_raw_response.create(
    model="openai/gpt-4.1-mini",  # explicit model = manual routing
    messages=[{"role": "user", "content": "Summarize this ticket."}],
    extra_body={"tokenburn": {"feature": "support-reply", "environment": "production"}},
)
print("request id:", raw.headers.get("x-tokenburn-request-id"))
print("model:", raw.headers.get("x-tokenburn-model"))
print("cost usd:", raw.headers.get("x-tokenburn-cost-usd"))
print("usage source:", raw.headers.get("x-tokenburn-usage-source"))
completion = raw.parse()
print(completion.choices[0].message.content)
```

Node with the official OpenAI SDK:

```js
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: `${process.env.TOKENBURN_URL ?? "http://localhost:3000"}/api/v1`,
  apiKey: process.env.TOKENBURN_KEY,
});

const { data, response } = await client.chat.completions
  .create({
    model: "openai/gpt-4.1-mini",
    messages: [{ role: "user", content: "Summarize this ticket." }],
  })
  .withResponse();

console.log(response.headers.get("x-tokenburn-cost-usd"));
console.log(data.choices[0].message.content);
```

### Model values and routing

| `model` | Behaviour |
| --- | --- |
| `openai/gpt-4.1-mini` | Manual: call this exact model. |
| `auto` | Automatic: choose from the active policy's candidates. |
| `recommend` | Return a recommendation without calling a provider. |
| `mock/echo-small` | Synthetic local reply. Requires `TOKENBURN_MOCK_PROVIDER=true`. |

Additional `tokenburn` fields: `mode`, `strategy`, `feature`, `environment`, `baselineModel`.
Organization allow/block lists, quality floors, context limits and hard budgets always apply.

### Avoid a paid key for the first test

With `TOKENBURN_MOCK_PROVIDER=true`, call a mock model:

```bash
curl -sS -X POST "$TOKENBURN_URL/api/v1/chat/completions" \
  -H "Authorization: Bearer $TOKENBURN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"mock/echo-small","messages":[{"role":"user","content":"hello"}]}'
```

The response includes `x-tokenburn-synthetic: true` and `tokenburn.synthetic: true`. Mock traffic is
always stored as synthetic and never counts as verified savings.

## Estimated versus provider-reported usage

| `usageSource` | Use it when |
| --- | --- |
| `provider_reported` | The provider returned token usage for this call. |
| `estimated` | You approximated tokens (local tokenizer, character heuristic, preflight). |
| `reconciled` | You matched the event to a provider usage export or invoice. |
| `synthetic` | The event is a mock, fixture or demo. |

Rules that keep reports honest:

- Do not label estimated counts as `provider_reported`; the label drives dashboards and savings.
- Mock-provider events are always stored as `synthetic`, regardless of what the request says.
- Only `provider_reported` or `reconciled` usage can produce realized savings.
- Historical costs are immutable: they use the pricing version effective at event time.

See [pricing-provenance.md](./pricing-provenance.md) for the catalog trust model.

## Handling errors and retries

Errors use a consistent shape:

```json
{
  "error": {
    "message": "The requested model is not in the active catalog.",
    "type": "invalid_request_error",
    "code": "model_not_found",
    "param": "model",
    "request_id": "req_..."
  }
}
```

Recommended handling:

- `401` / `403` — fix the API key or project scope; do not retry.
- `400` / `422` — fix the payload, model or missing pricing; do not retry unchanged.
- `429` — back off with jitter and retry within your rate budget.
- `5xx` — retry a bounded number of times. Use the same idempotency key for ingestion.
- Log `request_id`; do not log the API key or prompt text.

Ingestion is idempotent by `idempotencyKey` and falls back to `requestId`. A duplicate returns
`200` with `"duplicate": true`; a new event returns `201`.

## Data minimisation

Send token counts, model, provider, feature, environment, timestamps and small non-sensitive tags.
Do not send prompts, outputs, provider credentials, customer identifiers or personal data. Raw
prompt text is never required; `promptText` is accepted only for its length and hash.

## Related

- [HTTP API reference](./api.md)
- [OpenAPI schema](./openapi.yaml)
- [Pricing and provenance](./pricing-provenance.md)
- [Runnable example](../examples/usage-report)
- [Troubleshooting](./troubleshooting.md)
