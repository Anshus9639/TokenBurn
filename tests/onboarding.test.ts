import assert from "node:assert/strict";
import test from "node:test";
import { count, eq } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { AppDb } from "@/lib/db/client";
import {
  auditLogs,
  budgets,
  environments,
  memberships,
  organizations,
  projects,
  users,
} from "@/lib/db/schema";
import { verifyPassword } from "@/lib/crypto";
import { OnboardingError, provisionAccount, STARTER_ORG_SETTINGS } from "@/lib/onboarding";
import { createTestDb } from "./helpers/db";

const INPUT = {
  name: "Ada Lovelace",
  email: "Ada@Example.com",
  password: "long-enough-placeholder",
  orgName: "Acme Analytics",
  ip: "203.0.113.7",
  userAgent: "test-agent",
};

async function rows(db: AppDb, table: PgTable) {
  const result = await db.select({ value: count() }).from(table);
  return Number(result[0]?.value ?? 0);
}

/** Wraps the db so the Nth insert (by table) throws inside the transaction, exercising rollback. */
function failingInsertOn(db: AppDb, table: object): AppDb {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "transaction") {
        return (fn: (tx: AppDb) => Promise<unknown>) =>
          target.transaction((tx) =>
            fn(
              new Proxy(tx, {
                get(txTarget, txProp) {
                  if (txProp === "insert") {
                    return (tableArg: unknown) => {
                      if (tableArg === table) throw new Error("simulated provisioning failure");
                      return (txTarget as { insert: (value: unknown) => unknown }).insert(tableArg);
                    };
                  }
                  const value = Reflect.get(txTarget, txProp);
                  return typeof value === "function" ? value.bind(txTarget) : value;
                },
              }) as AppDb,
            ),
          );
      }
      const value = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as AppDb;
}

test("provisioning creates the whole starter workspace in one transaction", async () => {
  const { db, close } = await createTestDb();
  try {
    const result = await provisionAccount(db, INPUT);
    assert.equal(result.orgSlug, "acme-analytics");

    const [org] = await db.select().from(organizations).where(eq(organizations.id, result.orgId));
    assert.equal(org!.name, "Acme Analytics");
    assert.equal(org!.plan, "starter");
    assert.deepEqual(org!.settings, STARTER_ORG_SETTINGS);

    const [user] = await db.select().from(users).where(eq(users.id, result.userId));
    assert.equal(user!.email, "ada@example.com");
    assert.notEqual(user!.passwordHash, INPUT.password);
    assert.equal(verifyPassword(INPUT.password, user!.passwordHash), true);

    const [membership] = await db
      .select()
      .from(memberships)
      .where(eq(memberships.userId, result.userId));
    assert.equal(membership!.orgId, result.orgId);
    assert.equal(membership!.role, "owner");

    const [project] = await db.select().from(projects).where(eq(projects.id, result.projectId));
    assert.equal(project!.orgId, result.orgId);
    assert.equal(project!.slug, "first-project");

    const envs = await db.select().from(environments).where(eq(environments.projectId, result.projectId));
    assert.deepEqual(envs.map((env) => env.slug).sort(), ["development", "production"]);

    const [budget] = await db.select().from(budgets).where(eq(budgets.orgId, result.orgId));
    assert.equal(budget!.scope, "organization");
    assert.equal(budget!.limitUsd, "100.00");
    assert.equal(budget!.hardLimit, false);

    const [audit] = await db.select().from(auditLogs).where(eq(auditLogs.orgId, result.orgId));
    assert.equal(audit!.action, "org.created");
    assert.equal(audit!.actorEmail, "ada@example.com");

    assert.equal(await rows(db, organizations), 1);
    assert.equal(await rows(db, users), 1);
    assert.equal(await rows(db, memberships), 1);
    assert.equal(await rows(db, projects), 1);
    assert.equal(await rows(db, environments), 2);
    assert.equal(await rows(db, budgets), 1);
    assert.equal(await rows(db, auditLogs), 1);
  } finally {
    await close();
  }
});

test("a duplicate email is rejected and the attempted organization is rolled back", async () => {
  const { db, close } = await createTestDb();
  try {
    await provisionAccount(db, INPUT);

    await assert.rejects(
      provisionAccount(db, { ...INPUT, orgName: "Second Company", email: "ada@example.com" }),
      (error: unknown) => error instanceof OnboardingError && error.code === "email_taken",
    );

    assert.equal(await rows(db, organizations), 1, "the rolled-back organization must not exist");
    assert.equal(await rows(db, users), 1);
    assert.equal(await rows(db, projects), 1);
    assert.equal(await rows(db, budgets), 1);
    assert.equal(await rows(db, auditLogs), 1);
    assert.equal(
      (await db.select().from(organizations)).some((row) => row.name === "Second Company"),
      false,
    );
  } finally {
    await close();
  }
});

test("a taken workspace slug is retried with a suffix", async () => {
  const { db, close } = await createTestDb();
  try {
    const first = await provisionAccount(db, INPUT);
    const second = await provisionAccount(db, { ...INPUT, email: "grace@example.com", orgName: "Acme Analytics" });
    assert.equal(first.orgSlug, "acme-analytics");
    assert.equal(second.orgSlug, "acme-analytics-2");
    assert.notEqual(first.orgId, second.orgId);
    assert.equal(await rows(db, organizations), 2);
  } finally {
    await close();
  }
});

test("a mid-provisioning failure leaves no partial account", async () => {
  const { db, close } = await createTestDb();
  try {
    const broken = failingInsertOn(db, budgets);
    await assert.rejects(
      provisionAccount(broken, INPUT),
      (error: unknown) => error instanceof Error && error.message === "simulated provisioning failure",
    );

    assert.equal(await rows(db, organizations), 0);
    assert.equal(await rows(db, users), 0);
    assert.equal(await rows(db, memberships), 0);
    assert.equal(await rows(db, projects), 0);
    assert.equal(await rows(db, environments), 0);
    assert.equal(await rows(db, budgets), 0);
    assert.equal(await rows(db, auditLogs), 0);
  } finally {
    await close();
  }
});
