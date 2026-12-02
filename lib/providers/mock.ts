import type { CatalogSeed } from "@/lib/pricing";
import type { NormalizedUsage, ProviderAdapter } from "./types";

/**
 * The local mock provider. It never performs a network request: the transport layer
 * short-circuits to deterministic output instead. Every completion is labelled synthetic
 * and must never be recorded as provider-reported usage or counted as verified pricing.
 */
export const MOCK_PROVIDER_ID = "mock";
export const MOCK_PROVIDER_LABEL = "TokenBurn Mock";

export const MOCK_MODELS = ["echo-small", "echo-large"] as const;
export type MockModel = (typeof MOCK_MODELS)[number];

export const MOCK_SYNTHETIC_NOTE =
  "Synthetic output from the local TokenBurn mock provider. This is not provider-reported usage and must not be used for financial reconciliation.";

export const mockAdapter: ProviderAdapter = {
  id: "mock",
  label: MOCK_PROVIDER_LABEL,
  docsUrl: "https://github.com/tokenburn/tokenburn#mock-provider",
  defaultEndpoint: "tokenburn://mock/chat/completions",
  apiStyle: "openai",
  normalizeModel(rawModel) {
    return rawModel.trim().toLowerCase().replace(/^mock\//, "");
  },
  normalize(raw) {
    const usage =
      raw.usage && typeof raw.usage === "object" ? (raw.usage as Record<string, unknown>) : {};
    const asNumber = (value: unknown): number =>
      typeof value === "number" && Number.isFinite(value) ? value : 0;
    return {
      model: this.normalizeModel(String(raw.model ?? "")),
      inputTokens: asNumber(usage.prompt_tokens),
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: asNumber(usage.completion_tokens),
      reasoningTokens: 0,
      requestId: typeof raw.id === "string" ? raw.id : undefined,
      statusCode: 200,
      provenance: "synthetic",
    };
  },
  supportedModels: [...MOCK_MODELS],
  notes:
    "Deterministic local provider. Enabled only with TOKENBURN_MOCK_PROVIDER=true; usage is always synthetic.",
};

/** Pricing fixtures for the mock provider. Clearly separated from the real catalog. */
export const MOCK_PRICING_CATALOG: CatalogSeed[] = [
  {
    provider: MOCK_PROVIDER_ID,
    model: "echo-small",
    displayName: "Mock Echo Small",
    family: "mock",
    category: "economy",
    inputPerM: 0.1,
    cachedInputPerM: 0.02,
    outputPerM: 0.3,
    cacheWritePerM: null,
    contextWindow: 8192,
    maxOutput: 1024,
    qualityScore: 40,
    typicalLatencyMs: 5,
    version: 1,
    effectiveFrom: "2025-01-01T00:00:00.000Z",
    source: "mock-fixture",
    notes: "Synthetic fixture pricing for local testing. Never verified and never invoice-reconciled.",
  },
  {
    provider: MOCK_PROVIDER_ID,
    model: "echo-large",
    displayName: "Mock Echo Large",
    family: "mock",
    category: "mid",
    inputPerM: 0.5,
    cachedInputPerM: 0.1,
    outputPerM: 1.5,
    cacheWritePerM: null,
    contextWindow: 32768,
    maxOutput: 2048,
    qualityScore: 55,
    typicalLatencyMs: 15,
    version: 1,
    effectiveFrom: "2025-01-01T00:00:00.000Z",
    source: "mock-fixture",
    notes: "Synthetic fixture pricing for local testing. Never verified and never invoice-reconciled.",
  },
];

type MockMessage = {
  role: string;
  content?: string | Array<{ type?: string; text?: string }> | null;
};

function messageText(content: MockMessage["content"]): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (part.type === "text" ? (part.text ?? "") : ""))
    .filter(Boolean)
    .join("\n");
}

export function mockPromptText(messages: MockMessage[]): string {
  return messages
    .filter((message) => message.role === "user" || message.role === "system" || message.role === "developer")
    .map((message) => messageText(message.content))
    .filter(Boolean)
    .join("\n");
}

function tokenEstimate(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Deterministic, obviously synthetic reply. The same request always produces the same
 * content and token counts, so tests and demos are reproducible.
 */
export function buildMockReply(args: {
  messages: MockMessage[];
  model: string;
  maxOutputTokens: number;
}): { content: string; inputTokens: number; outputTokens: number } {
  const prompt = mockPromptText(args.messages).trim();
  const excerpt = prompt.slice(0, 280) || "(empty prompt)";
  const raw = `[TokenBurn mock · ${args.model}] Synthetic response. Echo: ${excerpt}`;
  const cap = Math.max(1, Math.floor(args.maxOutputTokens) * 4);
  const content = raw.slice(0, cap);
  return {
    content,
    inputTokens: tokenEstimate(prompt),
    outputTokens: tokenEstimate(content),
  };
}

export function mockUsage(args: {
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  requestId: string;
}): NormalizedUsage {
  return {
    model: args.model,
    inputTokens: args.inputTokens,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: args.outputTokens,
    reasoningTokens: 0,
    latencyMs: args.latencyMs,
    requestId: args.requestId,
    statusCode: 200,
    provenance: "synthetic",
  };
}
