"use server";

import { redirect } from "next/navigation";
import { asc, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { auditLogs, memberships, users } from "@/lib/db/schema";
import { verifyPassword } from "@/lib/crypto";
import { rateLimit } from "@/lib/cache";
import { clientMeta, createSession, destroySession, switchOrg } from "@/lib/auth";
import { OnboardingError, provisionAccount, type OnboardingResult } from "@/lib/onboarding";
import { communityConfig } from "@/lib/community/config";
import { setupStatus } from "@/lib/setup";
import { logEvent } from "@/lib/log";
import type { ActionState } from "./types";

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Email and password are required." };

  const meta = await clientMeta();
  const limit = await rateLimit(`login:${meta.ip}:${email}`, 10, 5 * 60_000);
  if (limit.backend === "unavailable") {
    return { error: "Sign-in is temporarily unavailable because rate limiting is offline. Try again shortly." };
  }
  if (!limit.ok) return { error: "Too many sign-in attempts. Try again in a few minutes." };
  // Second bucket keyed on the account only, so rotating a spoofed forwarding header
  // cannot reset the per-IP window.
  const accountLimit = await rateLimit(`login-account:${email}`, 20, 15 * 60_000);
  if (accountLimit.backend === "unavailable") {
    return { error: "Sign-in is temporarily unavailable because rate limiting is offline. Try again shortly." };
  }
  if (!accountLimit.ok) return { error: "Too many sign-in attempts for this account. Try again later." };

  const db = await getDb();
  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);
  const user = rows[0];
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return { error: "Invalid email or password." };
  }

  const membershipRows = await db
    .select({ orgId: memberships.orgId })
    .from(memberships)
    .where(eq(memberships.userId, user.id))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  if (!membershipRows[0]) return { error: "This account is not attached to an organization." };

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await createSession(user.id, membershipRows[0].orgId, meta.ip, meta.userAgent);
  await db.insert(auditLogs).values({
    orgId: membershipRows[0].orgId,
    actorId: user.id,
    actorEmail: user.email,
    actorType: "user",
    action: "auth.login",
    targetType: "session",
    summary: `${user.name} signed in.`,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  redirect("/dashboard");
}

export async function signupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!communityConfig().signupEnabled) {
    return {
      error:
        "Public sign-up is disabled on this deployment. Complete first-run setup or ask an administrator to add you.",
    };
  }

  const status = await setupStatus();
  if (status.required) redirect("/setup");

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const orgName = String(formData.get("orgName") ?? "").trim();

  if (name.length < 2) return { error: "Enter your full name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid work email." };
  if (password.length < 10) return { error: "Use at least 10 characters for your password." };
  if (orgName.length < 2) return { error: "Enter an organization name." };

  const meta = await clientMeta();
  const limit = await rateLimit(`signup:${meta.ip}`, 5, 60 * 60_000);
  if (limit.backend === "unavailable") {
    return { error: "Sign-up is temporarily unavailable because rate limiting is offline. Try again shortly." };
  }
  if (!limit.ok) return { error: "Too many sign-up attempts from this address." };

  const db = await getDb();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);
  if (existing.length) return { error: "An account with that email already exists." };

  let account: OnboardingResult;
  try {
    account = await provisionAccount(db, {
      name,
      email,
      password,
      orgName,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  } catch (error) {
    if (error instanceof OnboardingError) {
      if (error.code === "email_taken") return { error: "An account with that email already exists." };
      return { error: error.message };
    }
    logEvent("error", "onboarding.provision_failed", { error });
    return { error: "Could not create the workspace. Nothing was saved; try again." };
  }

  await createSession(account.userId, account.orgId, meta.ip, meta.userAgent);
  redirect("/dashboard");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function switchOrgAction(formData: FormData) {
  if (communityConfig().singleTenant) {
    redirect("/dashboard");
  }
  const orgId = String(formData.get("orgId") ?? "");
  const returnTo = String(formData.get("returnTo") ?? "/dashboard");
  if (orgId) await switchOrg(orgId);
  redirect(returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/dashboard");
}
