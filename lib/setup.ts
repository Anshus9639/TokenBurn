import fs from "node:fs";
import path from "node:path";
import { count, eq } from "drizzle-orm";
import { getDb, type AppDb } from "@/lib/db/client";
import { appMeta, users } from "@/lib/db/schema";
import {
  communityConfig,
  SETUP_COMPLETED_META_KEY,
  SETUP_TOKEN_ISSUED_META_KEY,
  SETUP_TOKEN_META_KEY,
  type CommunityConfig,
} from "@/lib/community/config";
import { randomToken, sha256, timingSafeEqualString } from "@/lib/crypto";
import type { EnvLike } from "@/lib/env";
import { logEvent } from "@/lib/log";

/** Generated setup tokens rotate after this window if setup is still pending. */
export const SETUP_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export type SetupStatus = {
  required: boolean;
  userCount: number;
  completed: boolean;
};

export type SetupTokenInfo = {
  /** Null when setup is already complete. */
  token: string | null;
  source: "env" | "file" | "generated" | "completed";
  /** Absolute path of the generated-token file, when one is used. */
  file: string | null;
  generated: boolean;
};

type SetupOptions = {
  db?: AppDb;
  env?: EnvLike;
};

export class SetupError extends Error {
  code: "already_completed" | "invalid_token";
  constructor(message: string, code: SetupError["code"]) {
    super(message);
    this.name = "SetupError";
    this.code = code;
  }
}

async function database(options: SetupOptions): Promise<AppDb> {
  return options.db ?? (await getDb());
}

function envOf(options: SetupOptions): EnvLike {
  return options.env ?? process.env;
}

/** True while the deployment has no users and first-run setup is still open. */
export async function setupStatus(db?: AppDb): Promise<SetupStatus> {
  const databaseClient = db ?? (await getDb());
  const userRows = await databaseClient.select({ value: count() }).from(users);
  const userCount = Number(userRows[0]?.value ?? 0);
  const completedRows = await databaseClient
    .select({ value: appMeta.value })
    .from(appMeta)
    .where(eq(appMeta.key, SETUP_COMPLETED_META_KEY))
    .limit(1);
  const completed = userCount > 0 || completedRows.length > 0;
  return { required: !completed, userCount, completed };
}

function tokenFilePath(config: CommunityConfig): string {
  return path.resolve(process.cwd(), config.setupTokenFile);
}

function readTokenFile(file: string): string | null {
  try {
    const value = fs.readFileSync(file, "utf8").trim();
    return value || null;
  } catch {
    return null;
  }
}

function writeTokenFile(file: string, token: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${token}\n`, { encoding: "utf8", mode: 0o600 });
  // Best effort: Windows does not implement POSIX modes, and the Docker image does.
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // ignore
  }
}

export function removeSetupTokenFile(env: EnvLike = process.env): void {
  try {
    fs.unlinkSync(tokenFilePath(communityConfig(env)));
  } catch {
    // The file may not exist; that is the desired end state either way.
  }
}

async function readMeta(db: AppDb, key: string): Promise<string | null> {
  const rows = await db.select({ value: appMeta.value }).from(appMeta).where(eq(appMeta.key, key)).limit(1);
  return rows[0]?.value ?? null;
}

async function putMeta(db: AppDb, key: string, value: string): Promise<void> {
  await db
    .insert(appMeta)
    .values({ key, value })
    .onConflictDoUpdate({ target: appMeta.key, set: { value, updatedAt: new Date() } });
}

/**
 * Resolves the one-time setup token. An operator-supplied `TOKENBURN_SETUP_TOKEN` always
 * wins. Otherwise the token is generated once, stored as a hash in `app_meta`, written to a
 * 0600 file and logged exactly at generation time. A missing or expired file is rotated,
 * because the plaintext cannot be recovered from the hash.
 */
export async function ensureSetupToken(options: SetupOptions = {}): Promise<SetupTokenInfo> {
  const db = await database(options);
  const env = envOf(options);
  const config = communityConfig(env);
  const status = await setupStatus(db);

  if (!status.required) {
    return { token: null, source: "completed", file: null, generated: false };
  }

  if (config.setupToken) {
    return { token: config.setupToken, source: "env", file: null, generated: false };
  }

  const file = tokenFilePath(config);
  const [storedHash, issuedAt] = await Promise.all([
    readMeta(db, SETUP_TOKEN_META_KEY),
    readMeta(db, SETUP_TOKEN_ISSUED_META_KEY),
  ]);
  const fileToken = readTokenFile(file);

  const issuedAtMs = issuedAt ? new Date(issuedAt).getTime() : Number.NaN;
  const fresh = Number.isFinite(issuedAtMs) && Date.now() - issuedAtMs < SETUP_TOKEN_TTL_MS;
  const fileMatches =
    fileToken !== null && storedHash !== null && timingSafeEqualString(sha256(fileToken), storedHash);

  if (fileToken && fileMatches && fresh) {
    return { token: fileToken, source: "file", file, generated: false };
  }

  const token = randomToken(24);
  const now = new Date();
  await putMeta(db, SETUP_TOKEN_META_KEY, sha256(token));
  await putMeta(db, SETUP_TOKEN_ISSUED_META_KEY, now.toISOString());
  writeTokenFile(file, token);

  // This is the only place the plaintext token is emitted. `setupCode` avoids the log
  // sanitizer's secret-field mask; the token is a 48-character random hex value.
  logEvent("warn", "setup.token_generated", {
    setupCode: token,
    filePath: file,
    expiresInHours: SETUP_TOKEN_TTL_MS / 3_600_000,
    hint: "Paste this one-time token into /setup. It is invalidated when setup completes.",
  });

  return { token, source: "generated", file, generated: true };
}

/**
 * Constant-time comparison against the operator token or the stored hash. Returns false
 * once any user exists, even if a stale token file is still on disk.
 */
export async function verifySetupToken(candidate: string, options: SetupOptions = {}): Promise<boolean> {
  if (!candidate) return false;
  const db = await database(options);
  const status = await setupStatus(db);
  if (!status.required) return false;

  const config = communityConfig(envOf(options));
  if (config.setupToken) {
    return timingSafeEqualString(candidate, config.setupToken);
  }

  const storedHash = await readMeta(db, SETUP_TOKEN_META_KEY);
  if (!storedHash) return false;
  return timingSafeEqualString(sha256(candidate), storedHash);
}

/** Removes the token hash, issue time and plaintext file after successful setup. */
export async function clearSetupToken(options: SetupOptions = {}): Promise<void> {
  const db = await database(options);
  await db.delete(appMeta).where(eq(appMeta.key, SETUP_TOKEN_META_KEY));
  await db.delete(appMeta).where(eq(appMeta.key, SETUP_TOKEN_ISSUED_META_KEY));
  removeSetupTokenFile(envOf(options));
}

/** Boot hook: make the token available before the first request reaches /setup. */
export async function ensureSetupTokenOnBoot(): Promise<void> {
  const info = await ensureSetupToken();
  if (info.source === "generated") return;
  if (info.source === "file") {
    logEvent("info", "setup.pending", {
      filePath: info.file,
      hint: "First-run setup is pending. Read the one-time token from the file or the generation log line.",
    });
  } else if (info.source === "env") {
    logEvent("info", "setup.pending", {
      tokenSource: "TOKENBURN_SETUP_TOKEN",
      hint: "First-run setup is pending. Use the operator-supplied setup token.",
    });
  } else {
    logEvent("info", "setup.complete", {});
  }
}
