import { count, eq } from "drizzle-orm";
import type { AppDb } from "@/lib/db/client";
import {
  appMeta,
  auditLogs,
  budgets,
  environments,
  memberships,
  organizations,
  projects,
  users,
  type OrgSettings,
} from "@/lib/db/schema";
import { SETUP_COMPLETED_META_KEY, SETUP_TOKEN_META_KEY } from "@/lib/community/config";
import { hashPassword } from "@/lib/crypto";
import { slugify } from "@/lib/utils";

export const STARTER_ORG_SETTINGS: OrgSettings = {
  timezone: "UTC",
  dataMode: "live",
  allowedModels: [],
  blockedModels: [],
  requireApprovalForRouting: true,
  hardLimitsEnabled: false,
  fallbackModel: "openai/gpt-4.1-mini",
};

export class OnboardingError extends Error {
  code: "email_taken" | "slug_exhausted" | "setup_completed";
  constructor(message: string, code: OnboardingError["code"]) {
    super(message);
    this.code = code;
  }
}

export type OnboardingInput = {
  name: string;
  email: string;
  password: string;
  orgName: string;
  timezone?: string;
  ip?: string | null;
  userAgent?: string | null;
};

export type ProvisionOptions = {
  /**
   * First-run setup: refuse to provision if any user already exists and claim a unique
   * marker inside the transaction so two concurrent setup requests cannot both win.
   */
  requireNoUsers?: boolean;
  /** Organization plan label. Defaults to `starter` for the legacy signup path. */
  plan?: string;
  /** IANA timezone stored in organization settings. Defaults to UTC. */
  timezone?: string;
};

export type OnboardingResult = {
  orgId: string;
  orgSlug: string;
  userId: string;
  projectId: string;
};

function constraintOf(error: unknown): string {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const candidate = current as { code?: string; constraint?: string; message?: string; cause?: unknown };
    if (candidate.constraint) return candidate.constraint;
    if (typeof candidate.message === "string") {
      const match = /constraint "([^"]+)"/.exec(candidate.message);
      if (match) return match[1]!;
    }
    current = candidate.cause;
  }
  return "";
}

function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const candidate = current as { code?: string; message?: string; cause?: unknown };
    if (candidate.code === "23505") return true;
    if (typeof candidate.message === "string" && /duplicate key value/i.test(candidate.message)) return true;
    current = candidate.cause;
  }
  return false;
}

const SLUG_ATTEMPTS = 5;

/**
 * Creates an organization, owner user, membership, first project, its production/development
 * environments, the initial monthly budget and the audit entry in one transaction. Any failure
 * rolls the whole signup back, so a half-provisioned organization can never be observed. A
 * concurrent signup with the same email surfaces as `email_taken`; a taken workspace slug is
 * retried with a numeric suffix.
 */
export async function provisionAccount(
  db: AppDb,
  input: OnboardingInput,
  options: ProvisionOptions = {},
): Promise<OnboardingResult> {
  const email = input.email.trim().toLowerCase();
  const passwordHash = hashPassword(input.password);
  const baseSlug = slugify(input.orgName) || "workspace";
  const plan = options.plan ?? "starter";
  const settings: OrgSettings = {
    ...STARTER_ORG_SETTINGS,
    timezone: options.timezone?.trim() || STARTER_ORG_SETTINGS.timezone,
  };

  for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt += 1) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;
    try {
      return await db.transaction(async (tx) => {
        if (options.requireNoUsers) {
          const [existing] = await tx.select({ value: count() }).from(users);
          if (Number(existing?.value ?? 0) > 0) {
            throw new OnboardingError("Setup has already been completed.", "setup_completed");
          }
          // A unique primary-key insert is the cross-process lock: the transaction that
          // wins owns first-run setup, and a concurrent one fails instead of creating a
          // second administrator.
          await tx.insert(appMeta).values({
            key: SETUP_COMPLETED_META_KEY,
            value: new Date().toISOString(),
          });
        }

        const [org] = await tx
          .insert(organizations)
          .values({ name: input.orgName.trim(), slug, plan, settings })
          .returning({ id: organizations.id });
        const [user] = await tx
          .insert(users)
          .values({ email, name: input.name.trim(), passwordHash, lastLoginAt: new Date() })
          .returning({ id: users.id });
        await tx.insert(memberships).values({ orgId: org!.id, userId: user!.id, role: "owner" });
        const [project] = await tx
          .insert(projects)
          .values({
            orgId: org!.id,
            name: "First Project",
            slug: "first-project",
            description: "Created automatically. Rename it or add another project.",
          })
          .returning({ id: projects.id });
        await tx.insert(environments).values([
          { orgId: org!.id, projectId: project!.id, name: "production", slug: "production" },
          { orgId: org!.id, projectId: project!.id, name: "development", slug: "development" },
        ]);
        await tx.insert(budgets).values({
          orgId: org!.id,
          name: "Organization monthly budget",
          scope: "organization",
          period: "monthly",
          limitUsd: "100.00",
          thresholds: [50, 75, 90, 100],
          createdBy: email,
        });
        await tx.insert(auditLogs).values({
          orgId: org!.id,
          actorId: user!.id,
          actorEmail: email,
          action: "org.created",
          targetType: "organization",
          targetId: org!.id,
          summary: `${input.name.trim()} created ${input.orgName.trim()}.`,
          ip: input.ip ?? null,
          userAgent: input.userAgent ?? null,
        });
        if (options.requireNoUsers) {
          // The one-time token is no longer useful once the first administrator exists.
          await tx.delete(appMeta).where(eq(appMeta.key, SETUP_TOKEN_META_KEY));
        }
        return { orgId: org!.id, orgSlug: slug, userId: user!.id, projectId: project!.id };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const constraint = constraintOf(error);
        if (constraint.includes("users_email") || constraint.includes("lower")) {
          throw new OnboardingError("An account with that email already exists.", "email_taken");
        }
        if (constraint.includes("organizations_slug")) continue;
        if (options.requireNoUsers) {
          throw new OnboardingError("Setup has already been completed.", "setup_completed");
        }
      }
      throw error;
    }
  }
  throw new OnboardingError(
    "Could not allocate a unique workspace address for that organization name. Try a different name.",
    "slug_exhausted",
  );
}
