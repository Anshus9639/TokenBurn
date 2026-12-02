import { validateEnv } from "@/lib/env";
import { scanWorkingTree } from "./secret-scan";

/**
 * Production release gate. It validates the environment the process was started with; it never
 * loads `.env.local`, because a release check must inspect the real deployment configuration.
 *
 *   NODE_ENV=production DATABASE_URL=... AUTH_SECRET=... ENCRYPTION_KEY=... npm run check:prod
 */

const env = process.env;
const errors: string[] = [];
const warnings: string[] = [];

if (env.NODE_ENV !== "production") {
  errors.push("NODE_ENV must be production for a release check (set NODE_ENV=production).");
}

const result = validateEnv(env);
for (const issue of result.errors) errors.push(`${issue.key}: ${issue.message}`);
for (const issue of result.warnings) warnings.push(`${issue.key}: ${issue.message}`);

if (env.TOKENBURN_MOCK_PROVIDER && !["0", "1", "true", "false"].includes(env.TOKENBURN_MOCK_PROVIDER)) {
  errors.push("TOKENBURN_MOCK_PROVIDER must be one of 0, 1, true or false.");
}

if (env.TOKENBURN_MOCK_PROVIDER === "1" || env.TOKENBURN_MOCK_PROVIDER === "true") {
  warnings.push(
    "TOKENBURN_MOCK_PROVIDER is enabled. Production responses will be synthetic and clearly labelled; disable it before serving real customers.",
  );
}

if (env.DATABASE_URL) {
  try {
    const host = new URL(env.DATABASE_URL).hostname;
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      warnings.push("DATABASE_URL points at localhost. That is fine for a single-host deployment but not for a managed database.");
    }
  } catch {
    // validateEnv already reports a malformed DATABASE_URL.
  }
}

if (env.TOKENBURN_ALLOW_SIGNUP === "true" || env.TOKENBURN_ALLOW_SIGNUP === "1") {
  warnings.push("Public signup is enabled. Anyone who can reach the instance can create a workspace.");
}

const findings = scanWorkingTree();
for (const finding of findings) {
  errors.push(`secret: ${finding.file}:${finding.line} matched ${finding.pattern}`);
}

if (warnings.length) {
  console.warn("Warnings:");
  for (const warning of warnings) console.warn(`  - ${warning}`);
}

if (errors.length) {
  console.error("\nProduction check failed:");
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log("\nProduction check passed: environment, demo settings, tenancy/signup and secret scan are clean.");
