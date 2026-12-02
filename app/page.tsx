import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Braces,
  Check,
  Database,
  GitBranch,
  LockKeyhole,
  Scale,
  Server,
} from "lucide-react";
import { BrandMark } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { setupStatus } from "@/lib/setup";

export const dynamic = "force-dynamic";

const navLinks = [
  { label: "Pipeline", href: "#pipeline" },
  { label: "What stays local", href: "#local" },
  { label: "Architecture", href: "#architecture" },
];

export default async function LandingPage() {
  const status = await setupStatus();
  if (status.required) redirect("/setup");

  return (
    <div className="relative overflow-hidden bg-obsidian">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[680px] bg-[radial-gradient(50%_48%_at_50%_0%,rgba(255,255,255,0.07),transparent_70%),radial-gradient(38%_36%_at_82%_6%,rgba(255,255,255,0.04),transparent_72%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[620px] grid-etch opacity-[0.35]" />

      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5">
        <Link href="/" className="flex items-center gap-2.5">
          <BrandMark className="size-6" />
          <span className="text-[13px] font-semibold tracking-[0.16em]">TOKENBURN</span>
          <span className="ml-1 hidden rounded border border-hairline-strong bg-white/[0.04] px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-ink-muted sm:inline">
            Community
          </span>
        </Link>
        <nav className="hidden items-center gap-6 text-[12px] text-ink-faint md:flex">
          {navLinks.map((link) => (
            <a key={link.href} href={link.href} className="transition-colors hover:text-ink">
              {link.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className="px-2 text-[12px] text-ink-muted transition-colors hover:text-ink">
            Sign in
          </Link>
          <Button asChild size="sm" variant="chrome">
            <Link href="/setup">
              Get started <ArrowRight className="size-3.5" />
            </Link>
          </Button>
        </div>
      </header>

      <main className="relative z-10">
        <section className="mx-auto grid w-full max-w-6xl gap-14 px-5 pb-20 pt-16 lg:grid-cols-[1.02fr_1fr] lg:items-center lg:pt-24">
          <div className="animate-fade-up">
            <div className="inline-flex items-center gap-2 rounded-full border border-hairline-strong bg-white/[0.04] px-3 py-1">
              <span className="size-1.5 rounded-full bg-[#D4D4D8]" />
              <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-muted">
                Self-hosted · Community edition
              </span>
            </div>
            <h1 className="mt-6 text-balance text-[44px] font-medium leading-[1.02] tracking-[-0.045em] sm:text-[56px]">
              <span className="text-ink">Know what your AI costs.</span>
              <br />
              <span className="chrome-text">Keep the data yourself.</span>
            </h1>
            <p className="mt-6 max-w-xl text-[14.5px] leading-[1.7] text-ink-muted">
              TokenBurn is a cost observability and governance layer for production AI.
              Normalize usage across OpenAI, Anthropic, Gemini, Groq and Mistral, price it
              server-side against a versioned catalog, attribute it to projects and features,
              and enforce budgets — all on infrastructure you control.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg" variant="chrome">
                <Link href="/setup">
                  Set up your workspace <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-ink-faint">
              <span className="flex items-center gap-1.5">
                <Check className="size-3" /> One process, one database
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="size-3" /> No provider key required to ingest
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="size-3" /> Server-side cost authority
              </span>
            </div>
          </div>

          <div className="panel relative overflow-hidden">
            <div className="flex items-center justify-between border-b border-hairline px-5 py-3">
              <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-faint">
                Ingest · normalized event
              </span>
              <Badge variant="outline">POST /api/v1/events</Badge>
            </div>
            <pre className="overflow-x-auto px-5 py-4 font-mono text-[11px] leading-[1.8] text-ink-muted">
{`{
  "provider": "openai",
  "model": "gpt-4.1",
  "feature": "invoice-extraction",
  "inputTokens": 76000,
  "cachedInputTokens": 24000,
  "outputTokens": 1500,
  "latencyMs": 1840,
  "promptHash": "sha256:9f2c…",
  "idempotencyKey": "inv_8f31c2"
}

→ { "costUsd": 0.1272, "pricingVersion": 1 }`}
            </pre>
            <div className="border-t border-hairline px-5 py-3 text-[11px] leading-relaxed text-ink-faint">
              Costs are computed on the server. Client-supplied prices are ignored, replays are
              deduplicated, and every row keeps the catalog version used at ingest.
            </div>
          </div>
        </section>

        <section className="border-y border-hairline-faint bg-[#0D0D0D]">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-2 divide-x divide-hairline-faint px-5 md:grid-cols-4">
            {[
              ["5", "provider adapters"],
              ["26", "database tables"],
              ["1", "required service"],
              ["100%", "server-priced events"],
            ].map(([value, label]) => (
              <div key={label} className="px-5 py-6 first:pl-0 last:pr-0">
                <div className="font-mono text-[22px] tabular tracking-tight text-ink">{value}</div>
                <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-faint">{label}</div>
              </div>
            ))}
          </div>
        </section>

        <section id="pipeline" className="mx-auto w-full max-w-6xl px-5 py-24">
          <div className="max-w-2xl">
            <div className="kicker">The pipeline</div>
            <h2 className="mt-3 text-[32px] font-medium leading-tight tracking-[-0.035em]">
              From raw provider usage to a defensible cost decision.
            </h2>
            <p className="mt-4 text-[13.5px] leading-relaxed text-ink-muted">
              One normalized event model. One authoritative pricing engine. No client-supplied
              costs, no silent re-pricing, no orphan spend.
            </p>
          </div>

          <div className="mt-12 grid gap-4 lg:grid-cols-3">
            {[
              {
                n: "01",
                icon: Braces,
                title: "Normalize",
                body: "Provider adapters translate OpenAI, Anthropic, Gemini, Groq and Mistral payloads into one event: tokens, cache reads, cache writes, latency, status and attribution.",
                foot: "POST /api/v1/events",
              },
              {
                n: "02",
                icon: Scale,
                title: "Price",
                body: "Cost is computed server-side using the catalog version effective at the event timestamp. Cached input, cache writes and reasoning tokens each get their own rate.",
                foot: "versioned catalog · immutable events",
              },
              {
                n: "03",
                icon: GitBranch,
                title: "Attribute",
                body: "Every event carries project, environment, feature, model and prompt fingerprint so spend maps to the team that caused it.",
                foot: "project · environment · feature",
              },
            ].map((card) => (
              <div key={card.n} className="panel group p-5 transition-colors hover:border-hairline-strong">
                <div className="flex items-center justify-between">
                  <div className="flex size-8 items-center justify-center rounded-md border border-hairline-strong bg-gradient-to-b from-[#242424] to-[#161616]">
                    <card.icon className="size-4 text-[#D4D4D8]" strokeWidth={1.5} />
                  </div>
                  <span className="font-mono text-[10px] text-ink-faint">{card.n}</span>
                </div>
                <h3 className="mt-4 text-[14px] font-medium text-ink">{card.title}</h3>
                <p className="mt-2 text-[12px] leading-relaxed text-ink-faint">{card.body}</p>
                <div className="mt-4 border-t border-hairline-faint pt-3 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-faint">
                  {card.foot}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section id="local" className="border-y border-hairline-faint bg-[#0D0D0D]">
          <div className="mx-auto grid w-full max-w-6xl gap-12 px-5 py-24 lg:grid-cols-[0.95fr_1.05fr] lg:items-center">
            <div>
              <div className="kicker">What stays local</div>
              <h2 className="mt-3 text-[32px] font-medium leading-tight tracking-[-0.035em]">
                Your usage data does not need a third party.
              </h2>
              <p className="mt-4 max-w-lg text-[13.5px] leading-relaxed text-ink-muted">
                Ingestion, pricing, analytics, budgets, governance, routing policies and the
                audit trail live in your PostgreSQL database. The gateway calls a provider only
                when you configure a credential for it.
              </p>
              <ul className="mt-6 space-y-3">
                {[
                  "Normalized events with per-request provenance",
                  "Immutable pricing history and verified-price flags",
                  "Budgets, thresholds, hard limits and approvals",
                  "Governance, alerts, reports and audit entries",
                  "Optional OpenAI-compatible routing gateway",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-[12.5px] text-ink-muted">
                    <Check className="mt-0.5 size-4 shrink-0 text-ink-muted" strokeWidth={1.4} />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="panel">
              <div className="flex items-center justify-between border-b border-hairline-faint px-5 py-3">
                <span className="kicker">Data boundaries</span>
                <Badge variant="good">Self-hosted</Badge>
              </div>
              <div className="divide-y divide-hairline-faint">
                {[
                  ["Usage events", "Your PostgreSQL database"],
                  ["Provider credentials", "Encrypted with AES-256-GCM; never returned to the browser"],
                  ["Sessions", "HttpOnly cookie; only the token hash is stored"],
                  ["Prompts", "Not required for ingestion; store a fingerprint instead"],
                  ["Provider calls", "Only through the gateway, only with configured credentials"],
                ].map(([label, value]) => (
                  <div key={label} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3">
                    <span className="text-[11.5px] text-ink-muted">{label}</span>
                    <span className="max-w-[60%] text-right font-mono text-[10px] text-ink-faint">{value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="architecture" className="mx-auto w-full max-w-6xl px-5 py-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="kicker">Architecture</div>
              <h2 className="mt-3 text-[26px] font-medium tracking-[-0.03em]">Boring, auditable infrastructure.</h2>
            </div>
            <p className="max-w-md text-[12px] leading-relaxed text-ink-faint">
              Next.js server components and actions, PostgreSQL with Drizzle, and optional
              shared rate limiting. PostgreSQL is the only required service; a single instance
              works without Redis and reports that mode in its health endpoint.
            </p>
          </div>
          <div className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-hairline bg-hairline-faint sm:grid-cols-3 lg:grid-cols-6">
            {[
              { icon: Server, label: "Next.js 15" },
              { icon: Database, label: "PostgreSQL" },
              { icon: Braces, label: "Drizzle ORM" },
              { icon: Scale, label: "Versioned pricing" },
              { icon: LockKeyhole, label: "Scoped access" },
              { icon: GitBranch, label: "OpenAI-compatible gateway" },
            ].map((item) => (
              <div key={item.label} className="flex items-center justify-center gap-2 bg-[#1B1B1B] px-4 py-5 text-center">
                <item.icon className="size-3.5 text-ink-faint" strokeWidth={1.5} />
                <div className="font-mono text-[11px] text-ink-muted">{item.label}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-5 pb-24 text-center">
          <div className="mx-auto max-w-2xl">
            <div className="kicker">Start here</div>
            <h2 className="mt-3 text-[34px] font-medium leading-tight tracking-[-0.04em]">
              Run it on your own infrastructure.
            </h2>
            <p className="mt-4 text-[13.5px] leading-relaxed text-ink-muted">
              Complete first-run setup to create the owner and the first project. Add a
              provider credential when you are ready to route requests; ingestion and analytics
              work without one.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg" variant="chrome">
                <Link href="/setup">
                  Set up your workspace <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-hairline-faint">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8">
          <div className="flex items-center gap-2.5">
            <BrandMark className="size-5" />
            <span className="text-[11px] font-semibold tracking-[0.16em] text-ink-muted">TOKENBURN</span>
          </div>
          <div className="flex items-center gap-6 text-[11px] text-ink-faint">
            <Link href="/login" className="hover:text-ink">Sign in</Link>
            <Link href="/setup" className="hover:text-ink">Set up</Link>
            <a href="#architecture" className="hover:text-ink">Architecture</a>
            <span className="font-mono text-[9px] uppercase tracking-[0.1em]">Community · v2.5</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
