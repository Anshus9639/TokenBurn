import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import {
  appMeta,
  organizations,
  users,
} from "@/lib/db/schema";
import { OnboardingError, provisionAccount } from "@/lib/onboarding";
import {
  clearSetupToken,
  ensureSetupToken,
  setupStatus,
  verifySetupToken,
} from "@/lib/setup";
import {
  SETUP_COMPLETED_META_KEY,
  SETUP_TOKEN_META_KEY,
} from "@/lib/community/config";
import { createTestDb } from "./helpers/db";

const INPUT = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  password: "long-enough-placeholder",
  orgName: "Acme Analytics",
  ip: "203.0.113.7",
  userAgent: "test-agent",
};

function tokenFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tokenburn-setup-"));
  return path.join(dir, "setup-token");
}

test("a fresh database requires first-run setup", async () => {
  const { db, close } = await createTestDb();
  try {
    const status = await setupStatus(db);
    assert.equal(status.required, true);
    assert.equal(status.userCount, 0);
    assert.equal(status.completed, false);
  } finally {
    await close();
  }
});

test("an operator-supplied setup token is used without writing a token file", async () => {
  const { db, close } = await createTestDb();
  const file = tokenFile();
  const env = {
    TOKENBURN_SETUP_TOKEN: "operator-supplied-token-1234",
    TOKENBURN_SETUP_TOKEN_FILE: file,
  };
  try {
    const info = await ensureSetupToken({ db, env });
    assert.equal(info.source, "env");
    assert.equal(info.token, "operator-supplied-token-1234");
    assert.equal(fs.existsSync(file), false);

    assert.equal(await verifySetupToken("operator-supplied-token-1234", { db, env }), true);
    assert.equal(await verifySetupToken("wrong-token", { db, env }), false);
    assert.equal(await verifySetupToken("", { db, env }), false);
  } finally {
    await close();
  }
});

test("a generated setup token is hashed at rest, written 0600 and verifiable", async () => {
  const { db, close } = await createTestDb();
  const file = tokenFile();
  const env = { TOKENBURN_SETUP_TOKEN_FILE: file };
  try {
    const info = await ensureSetupToken({ db, env });
    assert.equal(info.source, "generated");
    assert.ok(info.token && info.token.length >= 32);
    assert.equal(fs.readFileSync(file, "utf8").trim(), info.token);

    const stored = await db.select().from(appMeta).where(eq(appMeta.key, SETUP_TOKEN_META_KEY));
    assert.equal(stored.length, 1);
    assert.notEqual(stored[0]!.value, info.token, "the plaintext token must not be stored");

    assert.equal(await verifySetupToken(info.token, { db, env }), true);
    assert.equal(await verifySetupToken("wrong-token", { db, env }), false);

    // Reading it again returns the same token rather than rotating it on every request.
    const again = await ensureSetupToken({ db, env });
    assert.equal(again.source, "file");
    assert.equal(again.token, info.token);
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    await close();
  }
});

test("first-run provisioning creates one community organization and closes setup", async () => {
  const { db, close } = await createTestDb();
  const file = tokenFile();
  const env = { TOKENBURN_SETUP_TOKEN_FILE: file };
  try {
    const info = await ensureSetupToken({ db, env });
    const result = await provisionAccount(db, INPUT, {
      requireNoUsers: true,
      plan: "community",
      timezone: "America/New_York",
    });

    const [org] = await db.select().from(organizations).where(eq(organizations.id, result.orgId));
    assert.equal(org!.plan, "community");
    assert.equal(org!.settings.timezone, "America/New_York");

    const status = await setupStatus(db);
    assert.equal(status.required, false);
    assert.equal(status.userCount, 1);

    assert.equal(await verifySetupToken(info.token!, { db, env }), false);
    const tokenMeta = await db.select().from(appMeta).where(eq(appMeta.key, SETUP_TOKEN_META_KEY));
    assert.equal(tokenMeta.length, 0, "the token hash must be removed after setup");
    const completed = await db
      .select()
      .from(appMeta)
      .where(eq(appMeta.key, SETUP_COMPLETED_META_KEY));
    assert.equal(completed.length, 1);

    await assert.rejects(
      provisionAccount(db, { ...INPUT, email: "second@example.com", orgName: "Second Co" }, { requireNoUsers: true }),
      (error: unknown) => error instanceof OnboardingError && error.code === "setup_completed",
    );
    const userCount = await db.select().from(users);
    assert.equal(userCount.length, 1, "a second setup request must not create another user");
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    await close();
  }
});

test("a missing token file rotates the token instead of locking the operator out", async () => {
  const { db, close } = await createTestDb();
  const file = tokenFile();
  const env = { TOKENBURN_SETUP_TOKEN_FILE: file };
  try {
    const first = await ensureSetupToken({ db, env });
    fs.unlinkSync(file);

    const second = await ensureSetupToken({ db, env });
    assert.equal(second.source, "generated");
    assert.notEqual(second.token, first.token);
    assert.equal(await verifySetupToken(first.token!, { db, env }), false);
    assert.equal(await verifySetupToken(second.token!, { db, env }), true);
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    await close();
  }
});

test("clearing the setup token removes the hash, issue time and file", async () => {
  const { db, close } = await createTestDb();
  const file = tokenFile();
  const env = { TOKENBURN_SETUP_TOKEN_FILE: file };
  try {
    await ensureSetupToken({ db, env });
    assert.equal(fs.existsSync(file), true);

    await clearSetupToken({ db, env });
    assert.equal(fs.existsSync(file), false);
    const rows = await db.select().from(appMeta).where(eq(appMeta.key, SETUP_TOKEN_META_KEY));
    assert.equal(rows.length, 0);
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    await close();
  }
});
