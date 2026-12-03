# TokenBurn — AI cost intelligence you can self-host

TokenBurn is a free, open-source cost intelligence and routing gateway for LLM applications. It
ingests per-request usage, prices it server-side against a versioned catalog, attributes spend to
projects, features and environments, and turns that data into budgets, alerts, optimization
simulations, approval-gated routing and model evaluations.

**TokenBurn 2.5.1 is the Community edition.** It runs as one Next.js process with PostgreSQL 16+,
needs no paid infrastructure, and has no billing, license server or hosted dependency. Redis is
optional and only needed to share rate limits across instances.

[Five-minute quick start](#five-minute-quick-start) · [Documentation](docs/README.md) ·
[API](docs/api.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

## Why TokenBurn

Most LLM cost dashboards are hosted services that want your provider keys and your spend data.
TokenBurn is the opposite: a small, auditable application you run yourself.

- **One process, one database.** No microservices, no queue, no required cloud account.
- **Server-side pricing.** Clients send token counts, never costs. Historical costs are immutable.
- **Honest provenance.** Provider-reported, estimated, reconciled and synthetic usage are labelled
  separately. Mock data never becomes “verified savings”.
- **A real gateway, not just a dashboard.** Any OpenAI-compatible client can use
  `POST /api/v1/chat/completions`, including streaming and tools.
- **Governance included.** Budgets, approvals, RBAC, audit logs, allow/block lists and rollouts.
- **AGPL core, Apache-2.0 examples.** Self-host it, inspect it, fork it.

## Five-minute quick start

Requirements: Docker Engine 24+ with Compose v2, and Node.js 22/24 for the `.env` helper. The demo
uses the synthetic mock provider, so it needs **no OpenAI, Anthropic or other provider account**.

```bash
git clone https://github.com/Anshus9639/TokenBurn.git
cd TokenBurn
npm run init:docker -- --demo
docker compose up -d --build
docker compose ps
```

`init:docker` generates the three required secrets, writes `.env` with restrictive permissions
where the platform supports it, sets `TOKENBURN_BASE_URL=http://localhost:3000` and enables
`TOKENBURN_MOCK_PROVIDER=true`. It never overwrites an existing `.env`, and it refuses to run when
`NODE_ENV=production` unless `--allow-production` is passed explicitly.

Wait for `tokenburn-app-1` and `tokenburn-db-1` to report `healthy`, then confirm the API:

```bash
curl -s http://localhost:3000/api/v1/health
```

Expected: `"status":"ok"`, `"version":"2.5.1"`, `"database":"reachable"`,
`"databaseBackend":"postgres"` and `"mockProviderEnabled":true`.

Open <http://localhost:3000>, complete `/setup` with the one-time token, and create an API key in
**Projects → First Project → API keys**. Read the token with:

```bash
docker compose exec app cat /app/.data/setup-token
```

Then send the first synthetic event:

```bash
export TOKENBURN_URL=http://localhost:3000
export TOKENBURN_KEY=tb_live_YOUR_KEY

curl -sS -X POST "$TOKENBURN_URL/api/v1/events" \
  -H "Authorization: Bearer $TOKENBURN_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "provider": "mock",
    "model": "echo-small",
    "inputTokens": 1000,
    "outputTokens": 300,
    "feature": "quickstart",
    "environment": "production",
    "idempotencyKey": "quickstart-1"
  }'
```

A new event returns HTTP `201` with `costUsd: 0.000190`. Replaying the same `idempotencyKey` returns
`200` with `"duplicate": true` and does not double-count. Open **Analytics** to see the `quickstart`
feature; it is labelled synthetic.

The full walkthrough, including PowerShell commands and failure fixes, is in
[docs/quickstart.md](docs/quickstart.md). To keep the history, back up before you rely on it:
[docs/backup-restore.md](docs/backup-restore.md).

> **HTTPS note.** The container runs with `NODE_ENV=production`, so the session cookie is `Secure`.
> Browsers treat `http://localhost` as a secure context, so the local walkthrough works. Any other
> hostname over plain HTTP will not keep the session; terminate TLS there. See
> [docs/deployment.md](docs/deployment.md#reverse-proxy-and-tls).

### Screenshots

| Dashboard | Analytics | Project API keys |
| --- | --- | --- |
| ![Dashboard](docs/screenshots/2.5.1-dashboard.png) | ![Analytics](docs/screenshots/2.5.1-analytics.png) | ![API keys](docs/screenshots/2.5.1-keys.png) |

Screenshots come from a local Docker install with synthetic demo data. No provider keys or customer
data are shown.

## What you get

- **Usage ingestion** — one normalized event per request, priced server-side, deduplicated and
  attributed to a project, environment and feature. Single events or batches of up to 100.
- **Versioned pricing** — draft → publish → retire workflow, verified versus estimated provenance,
  and historical costs that never change retroactively.
- **Command Center** — spend, token and latency trends, anomaly detection, budget burn and open
  savings opportunities.
- **Analytics** — breakdowns by feature, model, provider, project and environment; request explorer;
  CSV export with `usage_source` and `is_synthetic`.
- **Optimization Studio** — simulate model swaps, prompt-cache ladders, output caps and routing
  changes; forecast 30-day spend.
- **AI Usage Coach** — evidence-backed recommendations and Q&A over measured usage.
- **Model Router** — manual, recommendation and automatic modes; org allow/block lists, quality
  floors, context limits and hard budgets; shadow/canary rollouts and evaluations.
- **Governance** — budgets, approvals, audit trail and RBAC.
- **OpenAI-compatible gateway** — point an OpenAI SDK at `/api/v1` and keep using chat completions.

## Verified scope

The 2.5.1 release gate covers:

- TypeScript, ESLint, the automated test suite, and a production standalone build.
- Docker Compose build and startup; PostgreSQL migrations before traffic; non-root runtime.
- Fresh-volume first-run setup, API-key creation and the one-time copy/dismiss flow, synthetic
  ingestion and duplicate handling.
- Persistence across app restart.
- `pg_dump` and `pg_restore` into a fresh stack with matching row counts and costs.
- Secret scan of the tree and history, `npm audit --omit=dev`, and `npm run check:prod`.

It does **not** claim:

- Live calls to OpenAI, Anthropic, Gemini, Groq or Mistral. Those adapters are implemented and
  covered by tests, but the default gate uses the synthetic mock provider. Live calls require your
  provider keys and are opt-in (`TOKENBURN_LIVE_SMOKE=1`).
- Invoice-level reconciliation between the pricing catalog and a provider bill.
- A particular TLS proxy, operating system or cloud provider.
- Horizontal scaling. The supported topology is one app instance; see
  [docs/deployment.md#single-instance-behaviour](docs/deployment.md#single-instance-behaviour).
- SOC 2, ISO 27001 or any security certification.

The full verification record and reproduction steps are in [docs/verification.md](docs/verification.md).
Known limitations are listed in [docs/faq.md](docs/faq.md) and
[docs/security-review.md](docs/security-review.md).

## Documentation

| Start here | Use it for |
| --- | --- |
| [Five-minute quick start](docs/quickstart.md) | Docker Compose, first admin, first synthetic event. |
| [Integration guide](docs/integrations.md) | Report usage, use the OpenAI-compatible gateway, retries and errors. |
| [HTTP API](docs/api.md) / [OpenAPI](docs/openapi.yaml) | Endpoints, fields, response shapes and machine-readable schema. |
| [Deployment](docs/deployment.md) | TLS, production Compose, upgrades, hardening. |
| [PostgreSQL](docs/postgresql.md) | Local or managed PostgreSQL, migrations, PGlite migration. |
| [Backup and restore](docs/backup-restore.md) | `pg_dump`, volume snapshots, restore drills. |
| [Pricing and provenance](docs/pricing-provenance.md) | Estimated vs provider-reported vs synthetic; savings. |
| [Security and retention](docs/security.md) | Stored data, retention and operator duties. |
| [Troubleshooting](docs/troubleshooting.md) | Setup, Docker, database, gateway and pricing failures. |
| [FAQ](docs/faq.md) | Common questions and limitations. |
| [Runnable example](examples/usage-report) | Send usage, read totals, exercise the gateway. |

The documentation index is [docs/README.md](docs/README.md).

## Configuration

The server validates its environment at boot and refuses to start in production when a required value
is missing or unsafe.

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

For local development without provider keys, set `TOKENBURN_MOCK_PROVIDER=true` and restart. The
mock provider runs in the same process, exposes `mock/echo-small` and `mock/echo-large`, and produces
deterministic replies without any network call.

Every mock response sets `x-tokenburn-synthetic: true` and a `tokenburn.mock` note. Usage is stored
with `usage_source = synthetic` and `is_synthetic = true`; mock pricing rows are never verified and
never contribute to realized savings. Mock models are only reachable by explicitly requesting
`mock/<model>` — automatic and recommendation routing never select them.

## Development

```bash
npm install
cp .env.example .env.local
npm run dev
```

A fresh database redirects to `/setup`; the one-time token appears in the boot log and
`.data/setup-token`. `npm run db:seed` optionally creates a development fixture and prints generated
credentials.

Checks:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run secret:scan
npm run check:prod    # production configuration and secret checks
```

`npm test` uses Node's test runner with PGlite and never calls a real provider unless
`TOKENBURN_LIVE_SMOKE=1` is set with real keys. The suite covers the cost engine, pricing workflow,
provider adapters, gateway selection/transport/orchestration, governance, onboarding, setup,
community configuration, the mock provider, tenant isolation, logging, rate limits and production
safety.

Other scripts: `npm run init:docker` (generate a Compose `.env`), `npm run example:usage` (runnable
integration example), `npm run db:generate` (Drizzle migrations), `npm run db:reset` (local PGlite
only), `npx tsx scripts/pg-verify.ts` (PostgreSQL end-to-end verification).

## Architecture

```text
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
scripts/            seed, reset, production checks, secret scan, migration, verification
tests/              node:test suites
docs/               quick start, API, deployment, backup, security, licensing, FAQ
examples/           Apache-2.0 integration examples
```

`Dockerfile`, `compose.yaml` and `.env.docker.example` provide the supported container deployment.
Local state lives in `.data/` and is gitignored.

## Contributing and security

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, DCO sign-off and pull requests.
- Report vulnerabilities privately through [SECURITY.md](SECURITY.md). Do not open a public issue
  with exploit details.
- By participating, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

The core application and documentation prose are licensed under **AGPL-3.0-only**. SDKs, the
[`examples/`](examples/) directory and the OpenAPI schema at
[`docs/openapi.yaml`](docs/openapi.yaml) are licensed under **Apache-2.0**. See
[LICENSE](LICENSE), [NOTICE](NOTICE), [examples/LICENSE](examples/LICENSE) and
[docs/licensing.md](docs/licensing.md).

If you run a modified TokenBurn as a network service, the AGPL requires you to offer the
corresponding source to its users. The project name and logo are trademarks; forks should use a
distinct identity.
