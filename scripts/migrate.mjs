#!/usr/bin/env node
/**
 * Applies the SQL migrations in ./drizzle to the database in DATABASE_URL.
 *
 * This is a plain ESM script (not TypeScript) so it runs inside the standalone
 * container image, whose node_modules only contains the traced runtime dependencies.
 *
 *   node scripts/migrate.mjs
 *
 * The app also migrates on first connection unless RUN_MIGRATIONS_ON_BOOT=false.
 */
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error("[migrate] DATABASE_URL is required");
  process.exit(1);
}

const attempts = Number(process.env.MIGRATE_ATTEMPTS ?? 30);
const delayMs = Number(process.env.MIGRATE_RETRY_MS ?? 2_000);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let lastError;
for (let attempt = 1; attempt <= attempts; attempt += 1) {
  const client = postgres(databaseUrl, { max: 1, prepare: false, connect_timeout: 10 });
  try {
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.end({ timeout: 5 });
    console.log("[migrate] migrations applied");
    process.exit(0);
  } catch (error) {
    lastError = error;
    await client.end({ timeout: 5 }).catch(() => {});
    if (attempt === attempts) break;
    console.warn(`[migrate] attempt ${attempt}/${attempts} failed, retrying in ${delayMs}ms`);
    await sleep(delayMs);
  }
}

console.error("[migrate] failed to apply migrations");
console.error(lastError);
process.exit(1);
