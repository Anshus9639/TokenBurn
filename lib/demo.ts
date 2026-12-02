import type { EnvLike } from "./env";

/**
 * Demo mode is an explicit, development-only opt-in. There are no built-in credentials:
 * the seed script generates a password and API key, prints them once and stores them in
 * an ignored local file. Production refuses every demo variable.
 */
export function isDemoModeEnabled(
  env: EnvLike = process.env,
  nodeEnv: string = env.NODE_ENV ?? "development",
): boolean {
  if (nodeEnv === "production") return false;
  return Boolean(env.DEMO_EMAIL?.trim() && env.DEMO_PASSWORD);
}

export function demoCredentials(
  env: EnvLike = process.env,
  nodeEnv: string = env.NODE_ENV ?? "development",
): { email: string; password: string } | null {
  if (!isDemoModeEnabled(env, nodeEnv)) return null;
  return {
    email: env.DEMO_EMAIL!.trim(),
    password: env.DEMO_PASSWORD!,
  };
}

export function assertDemoSeedAllowed(nodeEnv: string = process.env.NODE_ENV ?? "development") {
  if (nodeEnv === "production") {
    throw new Error("Refusing to seed demo data in production.");
  }
}

/** Settings that must never be present on a production deployment. */
export function demoEnvIssues(
  env: EnvLike = process.env,
  nodeEnv: string = env.NODE_ENV ?? "development",
): Array<{ key: string; message: string }> {
  if (nodeEnv !== "production") return [];
  const issues: Array<{ key: string; message: string }> = [];
  if (env.TOKENBURN_DEMO_SEED === "1") {
    issues.push({ key: "TOKENBURN_DEMO_SEED", message: "Demo seeding is disabled in production." });
  }
  for (const key of ["DEMO_EMAIL", "DEMO_PASSWORD", "DEMO_API_KEY"]) {
    if (env[key]) {
      issues.push({ key, message: `${key} must not be set in production; demo credentials are refused.` });
    }
  }
  return issues;
}
