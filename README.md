# TokenBurn — AI cost intelligence

TokenBurn is an open-source cost intelligence and routing gateway for LLM applications. It
ingests per-request usage, prices it server-side against a versioned catalog, attributes spend to
projects, features and environments, and turns that data into budgets, anomaly alerts, optimization
simulations, approval-gated routing, rollouts and model evaluations.

**TokenBurn 2.5 is the Community edition.** It is free to self-host, runs as one Next.js process,
and requires no paid infrastructure. PostgreSQL is the supported database; Redis is optional and
only needed to share rate limits across multiple instances. There is no billing, no license server
and no hosted dependency.

> Status: release candidate. The repository is not published yet. See
> [`docs/opensource-2.5-assessment.md`](docs/opensource-2.5-assessment.md) for the migration plan,
> [`docs/security-review.md`](docs/security-review.md) for the security posture and
> [`docs/api.md`](docs/api.md) for the HTTP API.

## What it does

- **Usage ingestion** — one normalized event per request, priced server-side, deduplicated and
  attributed to a project, environment and feature.
- **Versioned pricing** — provider/model rates with draft → publish → retire workflow, verified
  versus estimated provenance, and historical costs that never change retroactively.
- **Command Center** — spend, token and latency trends, anomaly detection, budget burn and open
  savings opportunities.
- **Analytics** — breakdowns by feature, model, provider, project and environment; request explorer;
  CSV export with synthetic-row labelling.
- **Optimization Studio** — simulate model swaps, prompt-cache ladders, output caps and routing
  changes; forecast 30-day spend.
- **AI Usage Coach** — evidence-backed recommendations and Q&A over measured usage.
- **Model Router** — manual, recommendation and automatic modes; org allow/block lists, quality
  floors, context limits and hard budgets; shadow/canary rollouts and evaluations.
- **Governance** — budgets, approvals, audit trail and RBAC.
- **OpenAI-compatible gateway** — point an OpenAI SDK at `/api/v1` and keep using chat completions.

## Quickstart

Requirements: Node.js 22 or 24, npm, and (for a production-like run) PostgreSQL 16+.

```bash
npm install
cp .env.example .env.local
npm run db:seed     # optional: development fixture with 55 days of synthetic usage
npm run dev
```

Open <http://localhost:3000>. A fresh database redirects to `/setup`; the one-time setup token is
printed in the boot log and written to `.data/setup-token`. If you ran `npm run db:seed`, use the
credentials it prints (they are also stored in `.data/demo-credentials.json`). There are no built-in
demo credentials.

`.env.example` leaves `AUTH_SECRET` and `ENCRYPTION_KEY` blank for local development only.
Generate real values before any non-local deployment:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"    # AUTH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" # ENCRYPTION_KEY
```

Production build (non-container):

```bash
npm run build
npm start                 # next start; prints a standalone-output notice
# or the standalone server:
PORT=3000 node .next/standalone/server.js
```

### Docker Compose

```bash
cp .env.docker.example .env   # set POSTGRES_PASSWORD, AUTH_SECRET, ENCRYPTION_KEY
docker compose up -d --build
```

See [`docs/deployment.md`](docs/deployment.md) for first-run setup, TLS/proxy, upgrades and the
single-instance model, and [`docs/backup-restore.md`](docs/backup-restore.md) for `pg_dump`,
restore and verification.

## Configuration

The server validates its environment at boot and refuses to start in production when a required
value is missing or unsafe.

| Variable | Required | Notes |
| --- | --- | --- |
| `AUTH_SECRET` | production | Session signing secret, at least 32 characters. |
| `ENCRYPTION_KEY` | production | Base64-encoded 32-byte AES-256-GCM key for provider credentials. |
| `DATABASE_URL` | production | PostgreSQL connection string. PGlite is development/test only. |
| `PGLITE_DATA_DIR` | development | Optional embedded-database directory. Must be unset in production. |
| `TOKENBURN_TENANCY` | no | `single` (default) or `multi`. |
| `TOKENBURN_ALLOW_SIGNUP` | no | Public signup requires `TOKENBURN_TENANCY=multi`. |
| `TOKENBURN_SETUP_TOKEN` | no | Operator-supplied one-time setup token. |
| `TOKENBURN_SETUP_TOKEN_FILE` | no | Defaults to `.data/setup-token`. |
| `TOKENBURN_BASE_URL` | no | Public origin used in examples and links. |
| `TOKENBURN_MOCK_PROVIDER` | no | Enables the labelled in-process mock provider. |
| `UPSTASH_REDIS_REST_URL` / `_TOKEN` | no | Shared rate limits. Without both, limits are per process. |
| `TRUST_PROXY` | no | Trust forwarded client IP headers behind your own proxy. |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY` | no | Operator-level provider keys; stored credentials take precedence. |

Development-only demo variables (`TOKENBURN_DEMO_SEED`, `DEMO_EMAIL`, `DEMO_PASSWORD`,
`DEMO_API_KEY`) are refused in production. `npm run db:seed` generates credentials instead of
shipping fixed ones.

## Mock provider

For local development without provider keys, set `TOKENBURN_MOCK_PROVIDER=true` and restart.
The mock provider runs in the same process, exposes `mock/echo-small` and `mock/echo-large`, and
produces deterministic replies without any network call.

Every mock response sets `x-tokenburn-synthetic: true` and a `tokenburn.mock` note. Usage is stored
with `usage_source = synthetic` and `is_synthetic = true`; mock pricing rows are never verified and
never contribute to realized savings. Mock models are only reachable by explicitly requesting
`mock/<model>` — automatic and recommendation routing never select them. See
[`docs/api.md`](docs/api.md#mock-provider-example).

## Security posture

- Passwords use scrypt with per-user salts; sessions are HttpOnly cookies backed by hashed tokens.
- API keys are stored as SHA-256 hashes with a prefix/last-four for display, scoped to one project
  and one environment, and rate-limited per key.
- Provider credentials are encrypted with AES-256-GCM; the UI only shows the last four characters.
- Every query is scoped by organization. Server actions check RBAC and write audit entries.
- Logs are structured JSON with credential-shaped strings and sensitive field names redacted.
- CSV exports neutralize spreadsheet formula injection.
- Production boot fails fast on weak secrets, a missing `DATABASE_URL`, the PGlite fallback, demo
  settings or a half-configured Redis pair.

Report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md). The detailed review,
including known limitations, is in [`docs/security-review.md`](docs/security-review.md).

## Development

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run check:prod    # production configuration and secret checks
```

`npm test` uses Node's test runner with PGlite and never calls a real provider unless
`TOKENBURN_LIVE_SMOKE=1` is set with real keys. Suites cover the cost engine, pricing workflow,
provider adapters, gateway selection/transport/orchestration, governance, onboarding, setup,
community configuration, the mock provider, tenant isolation, logging, rate limits and production
safety.

Other scripts: `npm run db:generate` (Drizzle migrations), `npm run db:reset` (local PGlite only),
`npx tsx scripts/pg-verify.ts` (PostgreSQL end-to-end verification).

## Architecture

```
app/
  (app)/            authenticated shell: dashboard, analytics, projects, explorer,
                    studio, coach, router, governance, alerts, settings
  api/v1/           events, usage, models, route, chat/completions, health
  setup/            first-run administrator provisioning
components/         design system and feature clients
lib/
  db/               schema, PGlite/Postgres client, dev seed
  gateway/          selection, orchestration, transport, recording, rollouts,
                    evaluations, circuit breaker
  providers/        OpenAI, Anthropic, Gemini, Groq, Mistral and local mock adapters
  community/        edition, tenancy, signup and mock switches
  pricing*.ts       pricing resolution and authoritative cost math
  governance.ts     allow/block lists, budgets, routing decisions
  ingest.ts         validation, normalization, dedupe
  auth.ts, crypto.ts, cache.ts, audit.ts, setup.ts, onboarding.ts
  log.ts, env.ts, shutdown.ts
drizzle/            SQL migrations
scripts/            seed, reset, production checks, secret scan, migration, PostgreSQL verification
tests/              node:test suites
docs/               assessment, API, deployment, backup/restore, security, licensing, troubleshooting
```

`Dockerfile`, `compose.yaml` and `.env.docker.example` provide the supported container deployment.

Local state lives in `.data/` and is gitignored.

## License

The core is licensed under **AGPL-3.0-only**. SDKs, examples and the OpenAPI schema are licensed
under Apache-2.0. See [`LICENSE`](LICENSE), [`NOTICE`](NOTICE) and
[`docs/licensing.md`](docs/licensing.md). Contributions are accepted under the terms in
[`CONTRIBUTING.md`](CONTRIBUTING.md).
