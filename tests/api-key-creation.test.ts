import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import type { AppDb } from "@/lib/db/client";
import { apiKeys, auditLogs, environments } from "@/lib/db/schema";
import { createProjectApiKey } from "@/lib/api-keys";
import { sha256 } from "@/lib/crypto";
import { createOrg, createProject, createTestDb } from "./helpers/db";

const ACTOR = { actorId: "user-1", actorEmail: "owner@example.com" };

describe("project API key creation", () => {
  let db: AppDb;
  let close: () => Promise<void>;
  let orgId: string;
  let projectId: string;

  before(async () => {
    const testDb = await createTestDb();
    db = testDb.db;
    close = testDb.close;
    orgId = await createOrg(db);
    projectId = await createProject(db, orgId);
  });

  after(async () => {
    await close();
  });

  it("returns the one-time token while persisting only its hash", async () => {
    const result = await createProjectApiKey(db, {
      orgId,
      projectId,
      environmentId: null,
      name: "production deploy",
      kind: "live",
      ...ACTOR,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;

    const { key } = result;
    assert.match(key.token, /^tb_live_[0-9a-f]{48}$/);
    assert.equal(key.prefix, key.token.slice(0, 11));
    assert.equal(key.lastFour, key.token.slice(-4));

    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, key.id));
    assert.ok(row);
    assert.equal(row.hash, sha256(key.token));
    assert.notEqual(row.hash, key.token);
    assert.equal(row.prefix, key.prefix);
    assert.equal(row.lastFour, key.lastFour);
    assert.equal(row.createdBy, ACTOR.actorEmail);
    assert.ok(!Object.values(row).includes(key.token), "the plaintext token must not be stored");

    const audits = await db.select().from(auditLogs).where(eq(auditLogs.targetId, key.id));
    assert.equal(audits.length, 1);
    assert.ok(!JSON.stringify(audits[0]).includes(key.token), "the audit record must not contain the token");
  });

  it("returns the token only from the creation call, never from a key-list projection", async () => {
    const created = await createProjectApiKey(db, {
      orgId,
      projectId,
      environmentId: null,
      name: "list projection",
      kind: "test",
      ...ACTOR,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.match(created.key.token, /^tb_test_[0-9a-f]{48}$/);

    // Mirrors the project page: the list selects display columns only and has no
    // access to the plaintext token or even the hash.
    const listed = await db
      .select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, lastFour: apiKeys.lastFour })
      .from(apiKeys)
      .where(eq(apiKeys.id, created.key.id));
    assert.equal(listed.length, 1);
    assert.deepEqual(Object.keys(listed[0]!).sort(), ["id", "lastFour", "name", "prefix"]);
    assert.ok(!JSON.stringify(listed).includes(created.key.token));
  });

  it("rejects a project owned by another organization", async () => {
    const otherOrg = await createOrg(db);
    const otherProject = await createProject(db, otherOrg, "Other Project");
    const result = await createProjectApiKey(db, {
      orgId,
      projectId: otherProject,
      environmentId: null,
      name: "cross-org",
      kind: "live",
      ...ACTOR,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, "Project not found.");
  });

  it("rejects an environment that belongs to another project", async () => {
    const otherOrg = await createOrg(db);
    const otherProject = await createProject(db, otherOrg, "Environment Project");
    const [environment] = await db
      .insert(environments)
      .values({ orgId: otherOrg, projectId: otherProject, name: "production", slug: "production" })
      .returning({ id: environments.id });

    const result = await createProjectApiKey(db, {
      orgId,
      projectId,
      environmentId: environment!.id,
      name: "wrong environment",
      kind: "live",
      ...ACTOR,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, "Environment not found for this project.");
  });

  it("returns the token without revalidating the page that renders it", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "lib/actions/projects.ts"), "utf8");
    const start = source.indexOf("export async function createApiKeyAction");
    const end = source.indexOf("export async function revokeApiKeyAction", start);
    assert.ok(start >= 0 && end > start);

    const actionBody = source.slice(start, end);
    assert.ok(
      !actionBody.includes("revalidatePath("),
      "createApiKeyAction must not revalidate in the response that carries the one-time token",
    );
  });
});
