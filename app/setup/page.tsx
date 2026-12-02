import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getSession } from "@/lib/auth";
import { BrandMark } from "@/components/app-shell";
import { SetupForm } from "@/components/setup-form";
import { setupAction } from "@/lib/actions/setup";
import { ensureSetupToken, setupStatus } from "@/lib/setup";

export const metadata = { title: "First-run setup" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const session = await getSession();
  if (session) redirect("/dashboard");

  const status = await setupStatus();
  if (!status.required) redirect("/login?setup=complete");

  const token = await ensureSetupToken();
  if (!token.token) redirect("/login?setup=complete");

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative flex flex-col px-6 py-6 sm:px-12 lg:px-20">
        <Link href="/" className="flex items-center gap-2.5 text-ink">
          <BrandMark className="size-6" />
          <span className="text-[13px] font-semibold tracking-[0.16em]">TOKENBURN</span>
        </Link>

        <div className="flex flex-1 items-center py-10">
          <div className="w-full max-w-[430px] animate-fade-up">
            <div className="kicker mb-3">First run · administrator setup</div>
            <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.035em]">
              Create the first
              <br />
              administrator account.
            </h1>
            <p className="mt-3 mb-8 text-[13px] leading-relaxed text-ink-faint">
              This page is available only while the deployment has no users. Setup creates one
              organization, its owner, a first project and a starter budget in a single
              transaction.
            </p>
            <SetupForm
              action={setupAction}
              tokenSource={token.source === "env" ? "env" : token.source === "generated" ? "generated" : "file"}
              tokenFile={token.file}
            />
          </div>
        </div>

        <p className="pt-8 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-faint">
          One-time token · transactional provisioning · audit entry
        </p>
      </div>

      <div className="relative hidden overflow-hidden border-l border-hairline lg:block">
        <div className="absolute inset-0 grid-etch opacity-40" />
        <div className="relative flex h-full flex-col justify-center gap-4 p-12 xl:p-16">
          <div className="flex items-center gap-2 text-ink-muted">
            <ShieldCheck className="size-4" strokeWidth={1.6} />
            <span className="kicker">What this creates</span>
          </div>
          {[
            ["01", "One organization", "A single workspace with the Community edition label. Tenant scoping stays in place."],
            ["02", "Owner membership", "Your account becomes the owner. Further members are added from Settings."],
            ["03", "First project", "A First Project with production and development environments."],
            ["04", "Starter budget", "A soft $100 monthly organization budget and an org.created audit entry."],
          ].map(([n, title, body]) => (
            <div key={n} className="panel flex gap-4 p-4">
              <span className="font-mono text-[11px] text-ink-faint">{n}</span>
              <div>
                <div className="text-[13px] font-medium text-ink">{title}</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-faint">{body}</p>
              </div>
            </div>
          ))}
          <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
            Already set up?{" "}
            <Link href="/login" className="text-ink underline decoration-hairline-strong underline-offset-4">
              Sign in
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
