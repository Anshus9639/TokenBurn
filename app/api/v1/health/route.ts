import { NextResponse } from "next/server";
import packageInfo from "@/package.json";
import { rawQuery } from "@/lib/db/client";
import { rateLimitDiagnostics } from "@/lib/cache";
import { databaseBackend } from "@/lib/env";
import { communityConfig } from "@/lib/community/config";
import { logEvent } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  const backend = databaseBackend();
  const rateLimit = await rateLimitDiagnostics();
  const rateLimitDegraded = rateLimit.configured && rateLimit.reachable === false;
  try {
    await rawQuery("select 1 as ok");
    let pricing: { activeModels: number; verifiedModels: number; unpricedPolicy: string } | null = null;
    try {
      const rows = await rawQuery<{ active: number | string; verified: number | string }>(
        `select count(*) filter (where status = 'published' and effective_from <= now() and (superseded_at is null or superseded_at > now())) as active,
                count(*) filter (where status = 'published' and verified and effective_from <= now() and (superseded_at is null or superseded_at > now())) as verified
         from model_pricing`,
      );
      pricing = {
        activeModels: Number(rows.rows[0]?.active ?? 0),
        verifiedModels: Number(rows.rows[0]?.verified ?? 0),
        unpricedPolicy: "reject_usage",
      };
    } catch (error) {
      logEvent("warn", "health.pricing_check_failed", { error });
    }
    return NextResponse.json(
      {
        status: rateLimitDegraded ? "degraded" : "ok",
        service: "tokenburn",
        version: packageInfo.version,
        database: "reachable",
        databaseBackend: backend,
        rateLimitBackend: rateLimit.backend,
        rateLimit,
        pricing,
        mockProviderEnabled: communityConfig().mockProviderEnabled,
        latencyMs: Date.now() - started,
        timestamp: new Date().toISOString(),
      },
      { status: rateLimitDegraded ? 503 : 200 },
    );
  } catch (error) {
    logEvent("error", "health.database_check_failed", { error, backend, latencyMs: Date.now() - started });
    return NextResponse.json(
      {
        status: "degraded",
        database: "unreachable",
        databaseBackend: backend,
        rateLimitBackend: rateLimit.backend,
        rateLimit,
        latencyMs: Date.now() - started,
      },
      { status: 503 },
    );
  }
}
