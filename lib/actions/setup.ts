"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { rateLimit } from "@/lib/cache";
import { clientMeta, createSession } from "@/lib/auth";
import { OnboardingError, provisionAccount } from "@/lib/onboarding";
import { clearSetupToken, ensureSetupToken, setupStatus, verifySetupToken } from "@/lib/setup";
import { logEvent } from "@/lib/log";
import type { ActionState } from "./types";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * First-run administrator provisioning. The route and this action both refuse to run once
 * any user exists; `provisionAccount({ requireNoUsers: true })` repeats that check inside
 * the transaction and claims a unique marker so concurrent requests cannot both succeed.
 */
export async function setupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const status = await setupStatus();
  if (!status.required) {
    return { error: "Setup has already been completed. Sign in instead." };
  }

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  const orgName = String(formData.get("orgName") ?? "").trim();
  const timezone = String(formData.get("timezone") ?? "UTC").trim() || "UTC";
  const setupToken = String(formData.get("setupToken") ?? "").trim();

  if (!setupToken) return { error: "Enter the one-time setup token." };
  if (name.length < 2) return { error: "Enter your full name." };
  if (!EMAIL.test(email)) return { error: "Enter a valid email address." };
  if (password.length < 10) return { error: "Use at least 10 characters for your password." };
  if (password !== confirmPassword) return { error: "The passwords do not match." };
  if (orgName.length < 2) return { error: "Enter an organization name." };
  if (!validTimezone(timezone)) return { error: "Enter a valid IANA timezone, for example UTC or America/New_York." };

  const meta = await clientMeta();
  const limit = await rateLimit(`setup:${meta.ip}`, 10, 60 * 60_000);
  if (limit.backend === "unavailable") {
    return { error: "Setup is temporarily unavailable because rate limiting is offline. Try again shortly." };
  }
  if (!limit.ok) return { error: "Too many setup attempts from this address. Try again later." };

  await ensureSetupToken();
  if (!(await verifySetupToken(setupToken))) {
    logEvent("warn", "setup.rejected", { reason: "invalid_token", ip: meta.ip });
    return { error: "Invalid or expired setup token. Read the current token from the server logs or token file." };
  }

  const db = await getDb();
  let account: { orgId: string; userId: string };
  try {
    account = await provisionAccount(
      db,
      { name, email, password, orgName, timezone, ip: meta.ip, userAgent: meta.userAgent },
      { requireNoUsers: true, plan: "community", timezone },
    );
  } catch (error) {
    if (error instanceof OnboardingError) {
      if (error.code === "setup_completed") {
        return { error: "Setup has already been completed. Sign in instead." };
      }
      if (error.code === "email_taken") {
        return { error: "An account with that email already exists." };
      }
      return { error: error.message };
    }
    logEvent("error", "setup.provision_failed", { error });
    return { error: "Could not create the administrator account. Nothing was saved; try again." };
  }

  await createSession(account.userId, account.orgId, meta.ip, meta.userAgent);
  try {
    await clearSetupToken();
  } catch (error) {
    logEvent("warn", "setup.token_cleanup_failed", { error });
  }
  logEvent("info", "setup.completed", { orgId: account.orgId, userId: account.userId });
  redirect("/dashboard");
}
