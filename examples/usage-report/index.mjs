#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * TokenBurn usage-report example.
 *
 * Sends one usage event, reads the project totals, and optionally calls the
 * OpenAI-compatible gateway. It uses only Node's built-in fetch (Node.js 22+), so it
 * has no dependencies and needs no paid provider credentials in the default mode.
 *
 *   TOKENBURN_URL=http://localhost:3000 TOKENBURN_KEY=tb_live_... \
 *     node examples/usage-report/index.mjs
 *
 * Modes:
 *   default     synthetic event through the local mock provider (TOKENBURN_MOCK_PROVIDER=true)
 *   --estimated estimated OpenAI usage, reported without calling a provider
 *   --gateway   one mock chat completion through the gateway
 *
 * Nothing here sends prompts, outputs, credentials or personal data. The gateway mode
 * sends a fixed, non-sensitive test message.
 */

const args = new Set(process.argv.slice(2));

if (args.has("--help") || args.has("-h")) {
  console.log(`Usage: node examples/usage-report/index.mjs [--estimated | --gateway]

Environment:
  TOKENBURN_URL              default http://localhost:3000
  TOKENBURN_KEY              required; a project API key (tb_live_...)
  TOKENBURN_FEATURE          default example-usage-report
  TOKENBURN_ENVIRONMENT      default production
  TOKENBURN_GATEWAY_MODEL    default mock/echo-small

Modes:
  (default)   send a synthetic mock event
  --estimated send an estimated OpenAI event without calling a provider
  --gateway   call the gateway with the local mock provider

Requires TOKENBURN_MOCK_PROVIDER=true for the default and gateway modes.`);
  process.exit(0);
}

const baseUrl = (process.env.TOKENBURN_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const apiKey = process.env.TOKENBURN_KEY?.trim();
const feature = process.env.TOKENBURN_FEATURE?.trim() || "example-usage-report";
const environment = process.env.TOKENBURN_ENVIRONMENT?.trim() || "production";
const gatewayModel = process.env.TOKENBURN_GATEWAY_MODEL?.trim() || "mock/echo-small";
const gatewayMode = args.has("--gateway");
const estimatedMode = args.has("--estimated");

if (!apiKey) {
  console.error("TOKENBURN_KEY is required. Create a project API key in Projects → API keys.");
  console.error("Then run: TOKENBURN_URL=http://localhost:3000 TOKENBURN_KEY=tb_live_... node examples/usage-report/index.mjs");
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${apiKey}`,
  "Content-Type": "application/json",
  "User-Agent": "tokenburn-example/2.5.1",
};

function describeError(error) {
  if (error.code === "mock_disabled") {
    return [
      "The mock provider is disabled on this deployment.",
      "Set TOKENBURN_MOCK_PROVIDER=true and restart, or rerun with --estimated",
      "to report estimated usage without calling a provider.",
    ].join("\n");
  }
  if (error.code === "pricing_missing") {
    return [
      "The model is not in the active pricing catalog.",
      "Check GET /api/v1/models or publish pricing in Settings → Pricing.",
    ].join("\n");
  }
  return error.message;
}

async function api(path, init = {}) {
  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, { ...init, headers: { ...headers, ...init.headers } });
  } catch (cause) {
    const error = new Error(`Could not reach ${baseUrl}. Is the stack running? (${cause.message})`);
    error.code = "network_error";
    throw error;
  }

  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text.slice(0, 500) };
  }

  if (!response.ok) {
    const detail = body?.error ?? {};
    const error = new Error(detail.message ?? `HTTP ${response.status}`);
    error.status = response.status;
    error.code = detail.code ?? "request_failed";
    error.details = detail.details;
    error.requestId = detail.request_id;
    throw error;
  }
  return { response, body };
}

function money(value) {
  return `$${Number(value ?? 0).toFixed(6)}`;
}

async function sendUsageEvent() {
  const provider = estimatedMode ? "openai" : "mock";
  const model = estimatedMode ? "gpt-4.1-mini" : "echo-small";
  const idempotencyKey = `${feature}-${estimatedMode ? "estimated" : "synthetic"}-${Date.now()}`;

  const event = {
    provider,
    model,
    inputTokens: 1000,
    outputTokens: 300,
    feature,
    environment,
    idempotencyKey,
    // The server forces `synthetic` for mock traffic. Estimated data is explicitly
    // labelled so it is never counted as provider-reported usage or realized savings.
    ...(estimatedMode ? { usageSource: "estimated" } : {}),
  };

  console.log(`Sending ${estimatedMode ? "estimated OpenAI" : "synthetic mock"} usage to ${baseUrl}`);
  console.log(`  feature=${feature} environment=${environment} model=${provider}/${model}`);

  const { response, body } = await api("/api/v1/events", {
    method: "POST",
    body: JSON.stringify(event),
  });
  const result = body.data;
  console.log(`POST /api/v1/events -> ${response.status}${result.duplicate ? " (duplicate)" : ""}`);
  console.log(`  id=${result.id}`);
  console.log(`  cost=${money(result.costUsd)} pricingVersion=${result.pricingVersion}`);

  const { body: listed } = await api("/api/v1/events?limit=100");
  const stored = listed.data.find((row) => row.id === result.id);
  if (stored) {
    console.log(`  stored usageSource=${stored.usageSource} isSynthetic=${stored.isSynthetic}`);
  }

  const query = new URLSearchParams({ groupBy: "feature", feature });
  const { body: usage } = await api(`/api/v1/usage?${query}`);
  const totals = usage.totals ?? {};
  console.log(`GET /api/v1/usage?groupBy=feature&feature=${feature}`);
  console.log(`  requests=${totals.requests} syntheticRequests=${totals.syntheticRequests}`);
  console.log(`  cost=${money(totals.costUsd)} inputTokens=${totals.inputTokens} outputTokens=${totals.outputTokens}`);

  if (!estimatedMode) {
    console.log("");
    console.log("Mock usage is stored as synthetic. It is never provider-reported spend");
    console.log("and never counts toward realized savings.");
  } else {
    console.log("");
    console.log("Estimated usage is labelled estimated. It is not provider-reported spend");
    console.log("and never counts toward realized savings.");
  }
}

async function callGateway() {
  console.log(`Calling the gateway at ${baseUrl}/api/v1/chat/completions with ${gatewayModel}`);
  const { response, body } = await api("/api/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      model: gatewayModel,
      messages: [{ role: "user", content: "Hello from the TokenBurn usage-report example." }],
      max_tokens: 64,
    }),
  });

  console.log(`POST /api/v1/chat/completions -> ${response.status}`);
  for (const name of [
    "x-tokenburn-request-id",
    "x-tokenburn-model",
    "x-tokenburn-mode",
    "x-tokenburn-usage-source",
    "x-tokenburn-cost-usd",
    "x-tokenburn-synthetic",
  ]) {
    const value = response.headers.get(name);
    if (value) console.log(`  ${name}: ${value}`);
  }

  const content = body?.choices?.[0]?.message?.content;
  if (content) console.log(`  reply: ${content}`);
  if (body?.tokenburn?.mock?.note) console.log(`  note: ${body.tokenburn.mock.note}`);
}

try {
  if (gatewayMode) {
    await callGateway();
  } else {
    await sendUsageEvent();
  }
} catch (error) {
  console.error("");
  console.error(`Request failed${error.status ? ` (HTTP ${error.status})` : ""}: ${describeError(error)}`);
  if (error.code) console.error(`  code: ${error.code}`);
  if (error.requestId) console.error(`  request_id: ${error.requestId}`);
  if (error.details && process.env.TOKENBURN_DEBUG === "1") {
    console.error(JSON.stringify(error.details, null, 2));
  }
  console.error("");
  console.error("See docs/troubleshooting.md and docs/integrations.md.");
  process.exitCode = 1;
}
