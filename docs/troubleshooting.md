# Troubleshooting

Start with the health endpoint and the process log:

```bash
curl -s http://localhost:3000/api/v1/health | jq
npm run dev            # or: docker compose logs -f app
```

`status: "degraded"` names the failing dependency. Every log line is structured and redacts
anything matching a key/token/secret/password field name.

## Setup and first login

**Every page redirects to `/setup`.**
The database has no completed setup. This is expected on a fresh install. Read the one-time token
from the boot log (`setup.token` line) or from `.data/setup-token`, then complete `/setup`.
If you supplied `TOKENBURN_SETUP_TOKEN`, that value wins and the generated file is ignored.

**`/setup` says the token is invalid.**
- Tokens are single-use; setup invalidates them on success.
- Restarting with a different `TOKENBURN_SETUP_TOKEN` replaces the stored hash.
- Copy the token exactly, without surrounding whitespace.

**`/setup` redirects to `/login?setup=complete`.**
Setup already succeeded. Sign in with the owner account you created.

**`/signup` says signup is disabled.**
Community defaults are single-workspace. Public signup requires both:

```bash
TOKENBURN_TENANCY=multi
TOKENBURN_ALLOW_SIGNUP=true
```

Restart after changing them. Single-workspace deployments intentionally use `/setup` instead.

**The login page shows no demo shortcut.**
Demo credentials are never created automatically. `npm run db:seed` is a development-only fixture
and refuses to run in production. Leave `DEMO_EMAIL` / `DEMO_PASSWORD` unset on any real deployment;
the boot check rejects them.

## Database and boot checks

**`Embedded PGlite is not supported in production`.**
Production requires PostgreSQL:

```bash
DATABASE_URL=postgres://user:pass@host:5432/tokenburn
```

PGlite (`PGLITE_DATA_DIR`) is for development and tests only. See `docs/deployment.md`.

**`AUTH_SECRET must be at least 32 characters` / `ENCRYPTION_KEY must be a base64-encoded 32-byte key`.**
Generate both:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"    # AUTH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" # ENCRYPTION_KEY
```

Changing `ENCRYPTION_KEY` makes previously saved provider credentials unreadable. Re-save them in
Settings → Providers.

**Migrations did not run.**
Boot runs migrations unless `RUN_MIGRATIONS_ON_BOOT=false`. The container entrypoint runs
`node scripts/migrate.mjs` first and then disables the duplicate boot migration. To run them manually:

```bash
docker compose run --rm app node scripts/migrate.mjs
```

A half-migrated database fails the boot check rather than serving inconsistent data.

## Docker Compose

**`app` is unhealthy or restarting.**
Run `docker compose logs app`. Common causes: `AUTH_SECRET`/`ENCRYPTION_KEY` missing or malformed,
`POSTGRES_PASSWORD` containing URL-reserved characters, or the database not ready. Check the database
with `docker compose exec db pg_isready -U tokenburn -d tokenburn`.

**Setup token changes on every restart.**
The token lives on the `tokenburn-data` volume at `/app/.data/setup-token`. If that volume is missing,
recreated or mounted read-only, the token rotates. Keep the volume, or set
`TOKENBURN_SETUP_TOKEN` explicitly before the first boot.

**Permission denied writing `.data`.**
The container runs as UID 1001. A bind mount created by root may not be writable. Use the named
volume from `compose.yaml`, or `chown 1001:1001` the bind-mount directory.

**`password authentication failed for user "tokenburn"`.**
The database volume was created with a different password. Either restore the original password or
remove the volume (destroys data) and start fresh. Changing `POSTGRES_PASSWORD` in `.env` does not
change an existing database role.

**The app port is reachable but `/api/v1/health` is not.**
The app binds `HOSTNAME=0.0.0.0` in the image. Confirm the proxy forwards to port 3000 and that the
health check has had time to start (`start_period` is 40s).

**Rate limiting returns `503 rate_limit_unavailable`.**
Upstash is configured but unreachable. Production fails closed when a configured shared limiter
cannot be reached. Fix `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`, or unset both to use
the in-process limiter (single instance only; the boot log warns).

## Gateway and routing

**`provider_not_configured`.**
The selected provider has no credential for this organization and no operator environment key.
Add a key in Settings → Providers or set `OPENAI_API_KEY` (etc.). Stored credentials take precedence
over environment keys.

**`model_not_found`.**
The requested model is not in the active pricing catalog. Use `provider/model` exactly as returned
by `GET /api/v1/models`, or publish pricing for the model in Settings → Pricing.

**`model_blocked` / `no_eligible_model`.**
An organization allow-list, block-list, quality floor, latency ceiling, context window or hard
budget excluded every candidate. The `excluded` list in the error details or the `/route` response
states the exact reason per model.

**`budget_exceeded` / `budget_exhausted`.**
A hard budget has no headroom for the estimated cost. Raise the budget in Governance or wait for
the period to reset. Soft budgets only alert.

**`no_configured_provider`.**
No provider credentials exist at all. Add one, or enable the mock provider for local development.

**Automatic routing refuses to run.**
Automatic mode requires an active routing policy whose mode is `automatic`. Recommendation mode
never calls a provider and returns the decision only.

**`mock_disabled`.**
The request asked for `mock/<model>` but `TOKENBURN_MOCK_PROVIDER` is not `true`. Enable it and
restart. Mock usage is always labelled synthetic and is never selected by `auto`/`recommend`.

## Pricing and reconciliation

**Some rows are labelled "Estimate".**
Only rows marked verified by an operator count as verified financial data. Estimates are priced
from seed values and are labelled throughout the UI and CSV.

**Some rows are labelled "Synthetic fixture".**
Mock models exist only to exercise the local pipeline. Their pricing is never verified and their
usage is never provider-reported, so it never contributes to verified savings.

**Totals include synthetic traffic.**
Check the amber **Synthetic usage in range** banner on Analytics, `syntheticRequests` in
`GET /api/v1/usage`, or the `is_synthetic` column in the CSV export. Remove the mock provider or
the demo fixture before reconciling spend.

**Costs are zero or missing.**
An event whose model has no active pricing row cannot be priced. The ingestion response and
`explainMissingPricing` in the UI name the missing model. Publish its pricing first.

**Timezone differences.**
Analytics ranges and daily series are computed in UTC. The organization timezone only affects
display labels; it never rewrites stored timestamps.

## Streaming, exports and UI

**Streaming works but analytics lags.**
Usage is recorded after the stream finishes, even if the client disconnects early. A very long
stream can therefore appear in analytics a few seconds after the last token.

**CSV looks like it has extra quotes or apostrophes.**
Cells that start with `=`, `+`, `-`, `@` are prefixed with `'` and values containing commas or
newlines are quoted, to prevent spreadsheet formula injection.

**Numbers do not match my provider invoice.**
TokenBurn prices the tokens you send using the catalog version active at event time. Provider
invoices include taxes, credits, committed-use discounts and rounding that the catalog does not
model. Use `docs/financial-reconciliation.md` for the comparison workflow.
