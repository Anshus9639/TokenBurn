#!/usr/bin/env node
/**
 * Generates a `.env` for Docker Compose from `.env.docker.example`.
 *
 * It never overwrites an existing `.env` unless `--force` is passed, and it never prints
 * the generated secrets. `--demo` also enables the mock provider and points the base URL
 * at http://localhost:3000 for the five-minute evaluation path.
 *
 * It refuses to run in a production shell unless `--allow-production` is passed explicitly.
 * That override exists for operators who intentionally want the helper to write a production
 * `.env`; it is documented in docs/deployment.md and docs/troubleshooting.md.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const cwd = process.cwd();
const envPath = path.join(cwd, ".env");
const templatePath = path.join(cwd, ".env.docker.example");
const args = new Set(process.argv.slice(2));
const force = args.has("--force");
const demo = args.has("--demo");
const allowProduction = args.has("--allow-production");
const help = args.has("--help") || args.has("-h");

if (help) {
  console.log(`Usage: node scripts/init-docker-env.mjs [--demo] [--force] [--allow-production]

  --demo                also enable TOKENBURN_MOCK_PROVIDER and use http://localhost:3000
  --force               overwrite an existing .env (the old file is not backed up)
  --allow-production    allow running when NODE_ENV=production (review the generated values)

The helper refuses to run when NODE_ENV=production unless --allow-production is passed.
`);
  process.exit(0);
}

if (process.env.NODE_ENV === "production" && !allowProduction) {
  console.error(
    "init:docker: refusing to run with NODE_ENV=production.\n" +
      "This helper writes demo-friendly defaults and generated secrets; running it in a production\n" +
      "shell can enable the mock provider or point TOKENBURN_BASE_URL at localhost.\n" +
      "Run it in a development shell, or pass --allow-production if you have reviewed the values\n" +
      "and intentionally want to generate a production .env. See docs/deployment.md.",
  );
  process.exit(1);
}

if (process.env.NODE_ENV === "production" && demo) {
  console.warn(
    "init:docker: WARNING: --allow-production with --demo writes TOKENBURN_MOCK_PROVIDER=true.\n" +
      "Disable the mock provider before serving real traffic.",
  );
}

if (!fs.existsSync(templatePath)) {
  console.error("init:docker: .env.docker.example is missing; run this from the repository root.");
  process.exit(1);
}

if (fs.existsSync(envPath) && !force) {
  console.error(
    "init:docker: .env already exists. Refusing to overwrite it.\n" +
      "Move it aside, or re-run with --force if you really want to replace it.",
  );
  process.exit(1);
}

const replacements = {
  POSTGRES_PASSWORD: randomBytes(24).toString("hex"),
  AUTH_SECRET: randomBytes(32).toString("hex"),
  ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  TOKENBURN_BASE_URL: demo ? "http://localhost:3000" : "https://tokenburn.example.com",
  TOKENBURN_MOCK_PROVIDER: demo ? "true" : "false",
};

let template = fs.readFileSync(templatePath, "utf8");
for (const [key, value] of Object.entries(replacements)) {
  const pattern = new RegExp(`^${key}=.*$`, "m");
  if (!pattern.test(template)) {
    console.error(`init:docker: .env.docker.example has no ${key}= line.`);
    process.exit(1);
  }
  template = template.replace(pattern, `${key}=${value}`);
}

fs.writeFileSync(envPath, template, { mode: 0o600 });
console.log("init:docker: wrote .env with freshly generated secrets (0600 where supported).");
console.log(`  POSTGRES_PASSWORD  generated (${replacements.POSTGRES_PASSWORD.length} hex chars)`);
console.log(`  AUTH_SECRET        generated (${replacements.AUTH_SECRET.length} hex chars)`);
console.log(`  ENCRYPTION_KEY     generated (base64, 32 bytes)`);
console.log(`  base URL           ${replacements.TOKENBURN_BASE_URL}`);
console.log(`  mock provider      ${replacements.TOKENBURN_MOCK_PROVIDER}`);
console.log("");
console.log("Next:");
console.log("  docker compose up -d --build");
console.log("  docker compose ps");
console.log("  open http://localhost:3000");
console.log("");
console.log("Read the one-time setup token with:");
console.log("  docker compose exec app cat /app/.data/setup-token");
if (demo) {
  console.log("");
  console.log("Demo mode uses the synthetic mock provider. Disable TOKENBURN_MOCK_PROVIDER for real usage.");
}
