import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CircleDot } from "lucide-react";
import { getSession } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";
import { BrandMark } from "@/components/app-shell";
import { ProviderLogo } from "@/components/brand/provider-logo";
import { loginAction } from "@/lib/actions/auth";
import { demoCredentials } from "@/lib/demo";
import { communityConfig } from "@/lib/community/config";
import { setupStatus } from "@/lib/setup";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/dashboard");

  const status = await setupStatus();
  if (status.required) redirect("/setup");

  const config = communityConfig();
  const demo = demoCredentials() ?? undefined;

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative flex flex-col px-6 py-6 sm:px-12 lg:px-20">
        <Link href="/" className="flex items-center gap-2.5 text-ink">
          <BrandMark className="size-6" />
          <span className="text-[13px] font-semibold tracking-[0.16em]">TOKENBURN</span>
        </Link>

        <div className="flex flex-1 items-center">
          <div className="w-full max-w-[380px] animate-fade-up">
            <div className="kicker mb-3">Workspace access</div>
            <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.035em]">
              Sign in to your
              <br />
              cost control plane.
            </h1>
            <p className="mt-3 mb-8 text-[13px] leading-relaxed text-ink-faint">
              Organization-scoped sessions, hashed project keys and encrypted provider
              credentials. The gateway forwards prompts only to the provider you configure;
              ingestion-only deployments make no provider calls.
            </p>
            <AuthForm
              mode="login"
              action={loginAction}
              demo={demo}
              signupEnabled={config.signupEnabled}
              setupRequired={status.required}
            />
          </div>
        </div>

        <div className="flex items-center gap-3 pt-8 text-[10px] text-ink-faint">
          {demo ? (
            <>
              <span className="flex items-center gap-1.5">
                <CircleDot className="size-2.5" /> Synthetic demo included
              </span>
              <span className="text-hairline-strong">/</span>
            </>
          ) : null}
          <span>{config.edition} edition</span>
        </div>
      </div>

      <div className="relative hidden overflow-hidden border-l border-hairline lg:block">
        <div className="absolute inset-0 grid-etch opacity-[0.5]" />
        <div className="absolute inset-0 bg-[radial-gradient(70%_55%_at_60%_18%,rgba(255,255,255,0.06),transparent_70%),radial-gradient(45%_45%_at_85%_75%,rgba(255,255,255,0.03),transparent_72%)]" />
        <div className="relative flex h-full flex-col justify-between p-12 xl:p-16">
          <div className="flex items-center justify-between">
            <span className="kicker">Self-hosted control plane</span>
            <span className="badge inline-flex items-center gap-1.5 rounded-full border border-hairline-strong bg-black/40 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-faint">
              <span className="size-1 rounded-full bg-[#6EE7B7]" /> Your database
            </span>
          </div>

          <div className="space-y-4">
            {[
              ["Usage ingestion", "Send normalized events from OpenAI, Anthropic, Gemini, Groq or Mistral."],
              ["Versioned pricing", "Every event keeps the catalog version used at ingest, so history never re-prices."],
              ["Attribution", "Projects, environments, features and prompt fingerprints map spend to its owner."],
              ["Governance", "Budgets, model restrictions, hard limits, approvals and an audit trail."],
            ].map(([title, body]) => (
              <div key={title} className="panel p-4">
                <div className="text-[13px] font-medium text-ink">{title}</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-faint">{body}</p>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-[10px] text-ink-faint">
            <span className="flex items-center gap-2">
              <span className="flex items-center gap-1.5" aria-hidden>
                {(["openai", "anthropic", "gemini", "groq", "mistral"] as const).map((p) => (
                  <ProviderLogo key={p} provider={p} size={12} decorative />
                ))}
              </span>
              <span className="hidden xl:inline">Provider adapters included</span>
            </span>
            <Link href="/" className="flex items-center gap-1.5 text-ink-muted hover:text-ink">
              Product overview <ArrowRight className="size-3" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
