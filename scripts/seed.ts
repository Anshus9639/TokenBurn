import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const CREDENTIALS_FILE = path.join(process.cwd(), ".data", "demo-credentials.json");

type DemoCredentials = { email: string; password: string; apiKey: string };

function readExisting(): Partial<DemoCredentials> {
  try {
    return JSON.parse(fs.readFileSync(CREDENTIALS_FILE, "utf8")) as Partial<DemoCredentials>;
  } catch {
    return {};
  }
}

async function main() {
  try {
    process.loadEnvFile(path.join(process.cwd(), ".env.local"));
  } catch {}

  if (process.env.NODE_ENV === "production") {
    console.error("[seed] refusing to seed demo data with NODE_ENV=production");
    process.exit(1);
  }

  const existing = readExisting();
  const credentials: DemoCredentials = {
    email: process.env.DEMO_EMAIL?.trim() || existing.email || "demo@tokenburn.dev",
    // No built-in password: generate one once and keep it in the ignored local file so
    // re-running the idempotent seed does not invalidate the credentials you are using.
    password: process.env.DEMO_PASSWORD || existing.password || randomBytes(15).toString("base64url"),
    apiKey:
      process.env.DEMO_API_KEY ||
      existing.apiKey ||
      `tb_live_${randomBytes(24).toString("hex")}`,
  };

  process.env.DEMO_EMAIL = credentials.email;
  process.env.DEMO_PASSWORD = credentials.password;
  process.env.DEMO_API_KEY = credentials.apiKey;

  fs.mkdirSync(path.dirname(CREDENTIALS_FILE), { recursive: true });
  fs.writeFileSync(CREDENTIALS_FILE, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600 });

  const { getDb, rawQuery } = await import("../lib/db/client");
  const { seedDatabase } = await import("../lib/db/seed");
  const db = await getDb();
  await seedDatabase(db);

  const stats = await rawQuery<{
    users: string;
    events: string;
    spend: string;
    projects: string;
  }>(
    `select
       (select count(*) from users)::text as users,
       (select count(*) from usage_events)::text as events,
       (select coalesce(sum(cost_usd), 0) from usage_events)::text as spend,
       (select count(*) from projects)::text as projects`,
  );
  console.log("[seed] ready", stats.rows[0]);
  console.log("[seed] development-only demo credentials (also written to .data/demo-credentials.json):");
  console.log(`[seed]   email:    ${credentials.email}`);
  console.log(`[seed]   password: ${credentials.password}`);
  console.log(`[seed]   api key:  ${credentials.apiKey}`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
