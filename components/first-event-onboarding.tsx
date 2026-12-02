import Link from "next/link";
import { ArrowRight, KeyRound, Radio, Terminal } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * Shown on an empty organization so the first usage event is one copy-paste away.
 * It never seeds data implicitly: the operator sends the event or enables the mock provider.
 */
export function FirstEventOnboarding({
  baseUrl,
  mockEnabled,
}: {
  baseUrl: string;
  mockEnabled: boolean;
}) {
  const eventCurl = `curl -X POST ${baseUrl}/api/v1/events \\
  -H "Authorization: Bearer $TOKENBURN_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"provider":"openai","model":"gpt-4.1-mini","feature":"onboarding","inputTokens":1200,"outputTokens":300}'`;

  return (
    <Card className="border-hairline-strong">
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info">First event</Badge>
          <span className="text-[13px] font-medium text-ink">This workspace has no usage yet</span>
        </div>
        <p className="max-w-3xl text-[12px] leading-relaxed text-ink-muted">
          TokenBurn only displays what you send it. No demo rows are created automatically. Complete the three steps
          below to see live cost, token and latency data on this page.
        </p>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-md border border-hairline p-3">
            <div className="flex items-center gap-2 text-[12px] font-medium text-ink">
              <KeyRound className="size-3.5 text-ink-faint" />
              1. Issue a key
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-faint">
              Create a project, then an API key scoped to it. The key is shown once.
            </p>
            <Button asChild size="sm" variant="secondary" className="mt-3 h-7">
              <Link href="/projects">
                Open projects
                <ArrowRight className="size-3" />
              </Link>
            </Button>
          </div>

          <div className="rounded-md border border-hairline p-3">
            <div className="flex items-center gap-2 text-[12px] font-medium text-ink">
              <Radio className="size-3.5 text-ink-faint" />
              2. Send usage
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-faint">
              Post a normalized event after any provider call, or route the call through the gateway.
            </p>
            <Button asChild size="sm" variant="secondary" className="mt-3 h-7">
              <Link href="/explorer">
                API explorer
                <ArrowRight className="size-3" />
              </Link>
            </Button>
          </div>

          <div className="rounded-md border border-hairline p-3">
            <div className="flex items-center gap-2 text-[12px] font-medium text-ink">
              <Terminal className="size-3.5 text-ink-faint" />
              3. Try it locally
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-faint">
              {mockEnabled
                ? "The mock provider is enabled. Route mock/echo-small through the gateway for labelled synthetic traffic."
                : "No provider key yet? Set TOKENBURN_MOCK_PROVIDER=true and restart to generate labelled synthetic traffic."}
            </p>
            {mockEnabled ? (
              <Badge variant="warn" className="mt-3">
                Mock enabled · synthetic only
              </Badge>
            ) : (
              <Badge variant="outline" className="mt-3">
                Mock disabled
              </Badge>
            )}
          </div>
        </div>

        <div>
          <div className="mb-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-faint">
            Ingestion example · replace the key
          </div>
          <pre className="overflow-x-auto rounded-md border border-hairline bg-[#0A0A0A] p-3 font-mono text-[11px] leading-relaxed text-ink-muted">
            {eventCurl}
          </pre>
        </div>
      </CardContent>
    </Card>
  );
}
