import { and, eq } from "drizzle-orm";
import type { AppDb } from "@/lib/db/client";
import { apiKeys, environments, projects } from "@/lib/db/schema";
import { generateApiKey } from "@/lib/crypto";
import { writeAudit } from "@/lib/audit";

export type CreateProjectApiKeyInput = {
  orgId: string;
  projectId: string;
  environmentId: string | null;
  name: string;
  kind: "live" | "test";
  actorId: string;
  actorEmail: string;
  ip?: string;
  userAgent?: string;
};

export type CreatedProjectApiKey = {
  id: string;
  token: string;
  prefix: string;
  lastFour: string;
};

export type CreateProjectApiKeyResult =
  | { ok: true; key: CreatedProjectApiKey }
  | { ok: false; error: string };

/**
 * Creates a project API key and returns the plaintext token exactly once.
 *
 * Only the SHA-256 hash is persisted. Callers must hand the token straight to the
 * one-time display and must never log it, store it, or include it in a later list
 * response.
 */
export async function createProjectApiKey(
  db: AppDb,
  input: CreateProjectApiKeyInput,
): Promise<CreateProjectApiKeyResult> {
  if (!input.projectId) return { ok: false, error: "Missing project." };
  if (input.name.length < 2) return { ok: false, error: "Give the key a descriptive name." };

  const projectRows = await db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(eq(projects.id, input.projectId), eq(projects.orgId, input.orgId)))
    .limit(1);
  if (!projectRows[0]) return { ok: false, error: "Project not found." };

  if (input.environmentId) {
    const envRows = await db
      .select({ id: environments.id })
      .from(environments)
      .where(and(eq(environments.id, input.environmentId), eq(environments.projectId, input.projectId)))
      .limit(1);
    if (!envRows[0]) return { ok: false, error: "Environment not found for this project." };
  }

  const generated = generateApiKey(input.kind);
  const [key] = await db
    .insert(apiKeys)
    .values({
      orgId: input.orgId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      name: input.name,
      prefix: generated.prefix,
      lastFour: generated.lastFour,
      hash: generated.hash,
      createdBy: input.actorEmail,
    })
    .returning({ id: apiKeys.id });
  if (!key) return { ok: false, error: "Could not create the API key." };

  await writeAudit(db, {
    orgId: input.orgId,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    action: "api_key.created",
    targetType: "api_key",
    targetId: key.id,
    summary: `Created ${input.kind} key "${input.name}" for ${projectRows[0].name}.`,
    metadata: { prefix: generated.prefix, lastFour: generated.lastFour },
    ip: input.ip,
    userAgent: input.userAgent,
  });

  return {
    ok: true,
    key: {
      id: key.id,
      token: generated.plaintext,
      prefix: generated.prefix,
      lastFour: generated.lastFour,
    },
  };
}
