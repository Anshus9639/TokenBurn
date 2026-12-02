import type { EnvIssue, EnvLike } from "@/lib/env";

/** Human-facing edition label. The database `plan` column is not used for billing. */
export const COMMUNITY_EDITION = "Community";

/** `app_meta` keys used by the one-time first-run setup flow. */
export const SETUP_TOKEN_META_KEY = "setup.token_hash";
export const SETUP_TOKEN_ISSUED_META_KEY = "setup.token_issued_at";
export const SETUP_COMPLETED_META_KEY = "setup.completed";

/** Relative to the process working directory. Overridable for container mounts. */
export const DEFAULT_SETUP_TOKEN_FILE = ".data/setup-token";

export type TenancyMode = "single" | "multi";

export type CommunityConfig = {
  edition: string;
  tenancy: TenancyMode;
  /** True when the deployment should present a single workspace. */
  singleTenant: boolean;
  /** Raw opt-in flag; public signup still requires multi tenancy. */
  allowSignup: boolean;
  /** Effective switch used by the UI and server actions. */
  signupEnabled: boolean;
  /** Enables the labelled in-process mock provider (`TOKENBURN_MOCK_PROVIDER`). */
  mockProviderEnabled: boolean;
  baseUrl: string;
  setupToken: string | null;
  setupTokenFile: string;
};

function trimmed(env: EnvLike, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function readFlag(env: EnvLike, key: string): boolean {
  const value = trimmed(env, key)?.toLowerCase();
  return value === "1" || value === "true";
}

/**
 * Community-edition switches. Defaults are deliberately conservative: one organization and
 * no public signup. Nothing here removes tenant scoping; it only changes provisioning and
 * presentation.
 */
export function communityConfig(env: EnvLike = process.env): CommunityConfig {
  const rawTenancy = trimmed(env, "TOKENBURN_TENANCY")?.toLowerCase();
  const tenancy: TenancyMode = rawTenancy === "multi" ? "multi" : "single";
  const allowSignup = readFlag(env, "TOKENBURN_ALLOW_SIGNUP");

  return {
    edition: COMMUNITY_EDITION,
    tenancy,
    singleTenant: tenancy === "single",
    allowSignup,
    signupEnabled: tenancy === "multi" && allowSignup,
    mockProviderEnabled: readFlag(env, "TOKENBURN_MOCK_PROVIDER"),
    baseUrl: trimmed(env, "TOKENBURN_BASE_URL") ?? "http://localhost:3000",
    setupToken: trimmed(env, "TOKENBURN_SETUP_TOKEN") ?? null,
    setupTokenFile: trimmed(env, "TOKENBURN_SETUP_TOKEN_FILE") ?? DEFAULT_SETUP_TOKEN_FILE,
  };
}

const BOOLEAN_FLAGS = ["TOKENBURN_ALLOW_SIGNUP", "TOKENBURN_MOCK_PROVIDER"] as const;

function absoluteHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Configuration checks merged into the normal environment validation. */
export function communityEnvIssues(
  env: EnvLike,
  nodeEnv: string = env.NODE_ENV ?? "development",
): { errors: EnvIssue[]; warnings: EnvIssue[] } {
  const errors: EnvIssue[] = [];
  const warnings: EnvIssue[] = [];
  const production = nodeEnv === "production";
  const config = communityConfig(env);

  const rawTenancy = trimmed(env, "TOKENBURN_TENANCY")?.toLowerCase();

  if (rawTenancy && rawTenancy !== "single" && rawTenancy !== "multi") {
    errors.push({
      key: "TOKENBURN_TENANCY",
      message: "TOKENBURN_TENANCY must be either single or multi.",
    });
  }

  for (const key of BOOLEAN_FLAGS) {
    const value = trimmed(env, key)?.toLowerCase();
    if (value && !["0", "1", "true", "false"].includes(value)) {
      errors.push({ key, message: `${key} must be one of 0, 1, true or false.` });
    }
  }

  if (config.baseUrl && !absoluteHttpUrl(config.baseUrl)) {
    errors.push({
      key: "TOKENBURN_BASE_URL",
      message: "TOKENBURN_BASE_URL must be an absolute http:// or https:// URL.",
    });
  }

  if (production && config.allowSignup && config.tenancy !== "multi") {
    errors.push({
      key: "TOKENBURN_ALLOW_SIGNUP",
      message:
        "Public signup requires TOKENBURN_TENANCY=multi. Single-workspace deployments use the first-run setup flow instead.",
    });
  }

  if (production && config.setupToken && config.setupToken.length < 16) {
    errors.push({
      key: "TOKENBURN_SETUP_TOKEN",
      message: "TOKENBURN_SETUP_TOKEN must be at least 16 characters in production.",
    });
  }

  if (production && config.mockProviderEnabled) {
    warnings.push({
      key: "TOKENBURN_MOCK_PROVIDER",
      message:
        "The local mock provider is enabled. Mock usage is labelled synthetic and is never recorded as provider-reported usage.",
    });
  }

  return { errors, warnings };
}

export function signupEnabled(env: EnvLike = process.env): boolean {
  return communityConfig(env).signupEnabled;
}
