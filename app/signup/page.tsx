import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { getSession } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";
import { BrandMark } from "@/components/app-shell";
import { signupAction } from "@/lib/actions/auth";
import { communityConfig } from "@/lib/community/config";
import { setupStatus } from "@/lib/setup";

export const metadata = { title: "Create workspace" };
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const session = await getSession();
  if (session) redirect("/dashboard");

  const status = await setupStatus();
  if (status.required) redirect("/setup");

  const config = communityConfig();
  if (!config.signupEnabled) {
    return (
      <div className="flex min-h-screen items-center justify-center px-6 py-10">
        <div className="w-full max-w-[430px]">
          <Link href="/" className="flex items-center gap-2.5 text-ink">
            <BrandMark className="size-6" />
            <span className="text-[13px] font-semibold tracking-[0.16em]">TOKENBURN</span>
          </Link>
          <div className="mt-10 panel p-6">
            <div className="flex items-center gap-2 text-ink-muted">
              <LockKeyhole className="size-4" strokeWidth={1.6} />
              <span className="kicker">Sign-up disabled</span>
            </div>
            <h1 className="mt-4 text-[24px] font-medium leading-tight tracking-[-0.035em]">
              This deployment does not allow public sign-up.
            </h1>
            <p className="mt-3 text-[12.5px] leading-relaxed text-ink-faint">
              Accounts are created by an organization owner from Settings. If you are the
              administrator and this is a fresh install, complete first-run setup instead.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href="/login"
                className="inline-flex h-9 items-center gap-2 rounded-md border border-hairline-strong bg-white/[0.04] px-3 text-[12.5px] text-ink transition-colors hover:border-hairline-strong hover:bg-white/[0.07]"
              >
                Sign in <ArrowRight className="size-3.5" />
              </Link>
              <Link href="/" className="text-[11.5px] text-ink-faint hover:text-ink">
                Product overview
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative flex flex-col px-6 py-6 sm:px-12 lg:px-20">
        <Link href="/" className="flex items-center gap-2.5 text-ink">
          <BrandMark className="size-6" />
          <span className="text-[13px] font-semibold tracking-[0.16em]">TOKENBURN</span>
        </Link>

        <div className="flex flex-1 items-center py-10">
          <div className="w-full max-w-[400px] animate-fade-up">
            <div className="kicker mb-3">New organization</div>
            <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.035em]">
              Create a cost
              <br />
              workspace.
            </h1>
            <p className="mt-3 mb-8 text-[13px] leading-relaxed text-ink-faint">
              You become the owner. Create projects, issue hashed ingest keys and set budgets.
              New workspaces start empty; synthetic fixtures are never created implicitly.
            </p>
            <AuthForm mode="signup" action={signupAction} signupEnabled={config.signupEnabled} />
          </div>
        </div>

        <p className="pt-8 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-faint">
          scrypt passwords · hashed keys · encrypted provider credentials
        </p>
      </div>

      <div className="relative hidden overflow-hidden border-l border-hairline lg:block">
        <div className="absolute inset-0 grid-etch opacity-40" />
        <div className="relative flex h-full flex-col justify-center gap-4 p-12 xl:p-16">
          {[
            ["01", "Tenant isolation", "Every query is scoped by organization membership and server-side role checks."],
            ["02", "Hashed keys", "Project ingest keys are stored as SHA-256 digests. Plaintext is shown once."],
            ["03", "Versioned pricing", "Events keep the catalog version used at ingest so history never re-prices silently."],
            ["04", "Approval gates", "Production routing changes wait for an explicit admin decision and an audit entry."],
          ].map(([n, title, body]) => (
            <div key={n} className="panel flex gap-4 p-4">
              <span className="font-mono text-[11px] text-ink-faint">{n}</span>
              <div>
                <div className="text-[13px] font-medium text-ink">{title}</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-faint">{body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
