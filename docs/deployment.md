# Deploying TokenBurn 2.5 (Community edition)

TokenBurn is a single Next.js process backed by PostgreSQL. There is no billing service, license
server, message broker or external queue. The supported self-hosted deployment is **Docker Compose +
PostgreSQL 16+**, with Node 22 or 24 supported for non-container installs.

Redis is optional. Without it, rate limits and the provider circuit breaker live in process memory,
which is correct for **one** app instance. See [Single-instance behaviour](#single-instance-behaviour).

Status: the Compose build, fresh-volume install, first-run setup, synthetic ingestion, restart
persistence and `pg_dump`/`pg_restore` round trip were verified on 2026-12-03 with Docker Engine
29.10.1 and Compose v5.8.1. Re-run the gate in [`security-review.md`](./security-review.md) on your
host and PostgreSQL version before a production rollout.

For a quick local run without Docker, see the root [`README.md`](../README.md).

## Prerequisites

- Docker Engine 24+ with the Compose v2 plugin, or Node.js 22/24 plus PostgreSQL 16+.
- A host with at least 1 vCPU, 1 GB RAM and a few GB of disk for a small workspace. Add disk for
  usage events; budget roughly 1 KB per event before indexes and backups.
- A domain and TLS if the instance is reachable from the internet.

## Docker Compose quick start

```bash
git clone https://github.com/Anshus9639/TokenBurn.git tokenburn
cd tokenburn
npm run init:docker          # or: cp .env.docker.example .env
```

With Node.js 22/24, `npm run init:docker` generates the three required secrets and writes `.env` with
mode `0600`. Add `-- --demo` to enable the synthetic mock provider and
`TOKENBURN_BASE_URL=http://localhost:3000`.

The helper refuses to run when `NODE_ENV=production` unless you pass `--allow-production`. That keeps
demo defaults out of a production shell; review the generated base URL, mock-provider setting and
secrets before starting. Without Node, copy the example file and set the values manually:

```bash
cp .env.docker.example .env
```

Edit `.env` and set the three required values:

```bash
# URL-safe, because it is embedded in DATABASE_URL. Use hex or base64url.
POSTGRES_PASSWORD=$(openssl rand -hex 24)
AUTH_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")
```

Then start the stack:

```bash
docker compose up -d --build
docker compose ps
```

The app health check calls `/api/v1/health`. PostgreSQL is not published on the host; the app reaches
it over the Compose network as `db:5432`.

### First-run setup

The container runs with `NODE_ENV=production`, so session cookies are `Secure` and the session
cookie is `__Host-tb_session`. **Serve a networked instance over HTTPS** (directly or through a TLS
terminating proxy). A production instance opened over a non-local plain-HTTP hostname will accept
the setup form but not persist the login session. Browsers treat `http://localhost` as a secure
context, so the local Docker quick start works; use HTTPS for every other hostname.

1. Open `https://your-domain` (or your `TOKENBURN_BASE_URL`). It redirects to `/setup`.
2. The one-time setup token is written to the `tokenburn-data` volume at `/app/.data/setup-token`
   and logged once at boot. Read it with:

   ```bash
   docker compose exec app cat /app/.data/setup-token
   docker compose logs app | grep setup.token_generated
   ```

   Or set `TOKENBURN_SETUP_TOKEN` (at least 16 characters) before the first boot and skip the file.
3. Create the administrator account. Setup is only available while no user exists, is rate-limited,
   and the token is deleted after success.
4. Create a project and an API key in the UI, then send a first event. With
   `TOKENBURN_MOCK_PROVIDER=true` you can record synthetic usage without a provider key.

Setup must be completed before exposing the instance publicly. Treat the boot log and token file as
sensitive until then.

## Configuration

The server validates its environment at boot and refuses to start in production when a required value
is missing or unsafe. `npm run check:prod` performs the same checks offline.

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | production | `postgres://user:pass@host:5432/db`. PGlite is development/test only. |
| `AUTH_SECRET` | production | Session signing secret, at least 32 characters. Rotating it signs everyone out. |
| `ENCRYPTION_KEY` | production | Base64 32-byte AES-256-GCM key for provider credentials. Rotating it makes saved credentials unreadable; re-save them. |
| `NODE_ENV` | production | Set automatically in the image. |
| `TOKENBURN_BASE_URL` | recommended | Public origin used in links and examples. |
| `TOKENBURN_TENANCY` | no | `single` (default) or `multi`. |
| `TOKENBURN_ALLOW_SIGNUP` | no | Public signup requires `TOKENBURN_TENANCY=multi`. |
| `TOKENBURN_SETUP_TOKEN` | no | Operator-supplied one-time token. |
| `TOKENBURN_SETUP_TOKEN_FILE` | no | Defaults to `.data/setup-token`. |
| `TOKENBURN_MOCK_PROVIDER` | no | Enables labelled synthetic completions. Off by default. |
| `UPSTASH_REDIS_REST_URL` / `_TOKEN` | no | Shared rate limits. Set both or neither. |
| `TRUST_PROXY` | no | `true` only behind your own proxy that overwrites client IP headers. |
| `RUN_MIGRATIONS_ON_BOOT` | no | Defaults to true. The container entrypoint migrates explicitly and disables this. |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY` | no | Instance-wide provider keys; stored per-organization credentials take precedence. |

`.env` holds secrets and is gitignored. Back it up with the database; losing `ENCRYPTION_KEY` makes
stored provider credentials unusable.

## Single-instance behaviour

- Rate limits use an in-memory fallback unless both Upstash variables are set. In a multi-instance
  deployment that fallback allows roughly N× the configured request rate.
- Provider circuit-breaker state is always in process memory, even with Upstash.
- Background work (rollout evaluation, alert checks) is request-driven; there is no worker fleet or
  scheduler to coordinate.
- Do not scale the `app` service horizontally without load-balancer session affinity and a shared
  rate-limit store, and understand that circuit state still diverges per instance.

The Compose file runs exactly one app instance. That is the supported topology.

## Reverse proxy and TLS

Terminate TLS at a trusted proxy (Caddy, nginx, Traefik or a cloud load balancer) and forward to the
app on `127.0.0.1:3000` or the Compose network.

- Set `TOKENBURN_BASE_URL` to the external `https://` origin.
- Set `TRUST_PROXY=true` only when the proxy overwrites `X-Forwarded-For`. Otherwise a client can
  spoof its IP and defeat IP-based rate limits.
- Pass `Host`, `X-Forwarded-Proto` and `X-Forwarded-For`.
- HSTS is not set by the app (it would break plain-HTTP local installs). Enable it at the proxy after
  TLS works.
- Keep the app port off the public interface; publish only the proxy.

The session cookie is `__Host-tb_session` in production, so the public origin must be HTTPS and served
at the domain root (no path prefix).

## Health and observability

`GET /api/v1/health` returns `200` with dependency status when the database is reachable. It reports
`database` (`reachable`/`unreachable`), `databaseBackend` (`postgres`/`pglite`), the rate-limit
backend, pricing-catalog state, the running `version` and whether the mock provider is enabled. Use
it for liveness; do not use it to decide whether a request can be served.

Logs are one JSON object per line on stdout. Field names matching key/token/secret/password/credential
are redacted, as are credential-shaped strings. Ship logs to your own aggregator if you need
retention beyond the container runtime's default.

```bash
docker compose logs -f app
docker compose logs -f db
```

## Upgrades

```bash
git pull                 # or unpack the new release
docker compose build
docker compose up -d
```

The entrypoint runs `node scripts/migrate.mjs` before starting the server, so migrations are applied
once, in order. Back up the database first (see [`backup-restore.md`](./backup-restore.md)). Check the
release notes for any manual step.

To run migrations without starting traffic:

```bash
docker compose run --rm app node scripts/migrate.mjs
```

### Migrating an existing PGlite install

TokenBurn 2.4 development installs kept data in embedded PGlite under `.data/pg`. PGlite is
development/test only and must not back a production or multi-process deployment. To keep an
existing history, copy it into PostgreSQL before switching `DATABASE_URL`:

```bash
npm ci
DATABASE_URL=postgres://user:pass@host:5432/tokenburn \
  npx tsx scripts/migrate-pglite-to-postgres.ts
```

Set `PGLITE_DATA_DIR` if the embedded data lives outside `.data/pg`. The script applies pending
Drizzle migrations to the target, copies every `public` table in foreign-key order with
`INSERT … ON CONFLICT DO NOTHING` (safe to re-run), and then compares per-table row counts, total
`usage_events`, total cost and per-organization costs. It exits non-zero on any mismatch. Take a
backup of the PostgreSQL target before the first run.

### Schema and migration rules

- `drizzle/` holds forward-only SQL migrations; `npm run db:generate` creates new ones from
  `lib/db/schema.ts`.
- Boot-time migration is convenient for the single instance Compose topology. For a controlled
  release step, set `RUN_MIGRATIONS_ON_BOOT=false` and run `scripts/migrate.mjs` explicitly. The
  container entrypoint already does this.
- Historical `model_pricing` rows are never updated in place. Corrections are new versions with
  `effective_from`/`superseded_at`.
- Provision the database with UTF8 encoding (the default for managed PostgreSQL). Non-UTF8
  clusters, such as a Windows `initdb` default of WIN1252, reject non-Latin text.

## Non-container deployment

```bash
npm ci
npm run build
NODE_ENV=production \
DATABASE_URL=postgres://... \
AUTH_SECRET=... \
ENCRYPTION_KEY=... \
node .next/standalone/server.js
```

Run it under a process supervisor (systemd, launchd, s6) that restarts on failure and forwards
`SIGTERM` for graceful shutdown. The app runs migrations on first connection unless
`RUN_MIGRATIONS_ON_BOOT=false`. Put it behind a TLS-terminating proxy as described above.

## Hardening checklist

- [ ] Unique, randomly generated `AUTH_SECRET`, `ENCRYPTION_KEY` and database password.
- [ ] Database not exposed on a public interface; encrypted backups.
- [ ] TLS at the proxy; app port bound to localhost or the private network.
- [ ] Setup completed; setup token file/logs no longer sensitive.
- [ ] Public signup left off unless you intend a multi-workspace instance.
- [ ] `TOKENBURN_MOCK_PROVIDER` off for real usage.
- [ ] Log shipping and retention decided; do not ship secrets.
- [ ] `npm audit --omit=dev`, `npm run secret:scan` and a restore test done before upgrades.
- [ ] Host patched; container images rebuilt for security updates.

## Troubleshooting

See [`troubleshooting.md`](./troubleshooting.md) for startup, database, setup, mock-provider and
health-check problems.
