# PostgreSQL setup

TokenBurn uses PostgreSQL for any durable or multi-process deployment. The embedded PGlite database
is for local development and tests only; production boot refuses to fall back to it.

| Mode | When to use | Storage |
| --- | --- | --- |
| PGlite | local development, tests, one process | `.data/pg` (WASM PostgreSQL) |
| PostgreSQL 16+ | Docker Compose, production, backups, multiple processes | external database |

The Compose stack pins `postgres:16-alpine`. The PostgreSQL integration suite has also been run
against PostgreSQL 18. Both use the same Drizzle schema and queries.

## Local PostgreSQL with Docker

If you are not using the supplied Compose stack, start a standalone database:

```bash
docker run --name tokenburn-postgres -d --restart unless-stopped \
  -e POSTGRES_USER=tokenburn \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
  -e POSTGRES_DB=tokenburn \
  -p 127.0.0.1:5432:5432 \
  -v tokenburn-postgres-data:/var/lib/postgresql/data \
  postgres:16-alpine
```

Use a URL-safe password, or percent-encode reserved characters in the connection string. Then set:

```bash
DATABASE_URL=postgres://tokenburn:<password>@127.0.0.1:5432/tokenburn
```

Start the app in development:

```bash
npm ci
DATABASE_URL=postgres://tokenburn:<password>@127.0.0.1:5432/tokenburn npm run dev
```

On boot, `lib/db/client.ts` applies pending Drizzle migrations unless
`RUN_MIGRATIONS_ON_BOOT=false`. The container entrypoint runs `scripts/migrate.mjs` explicitly before
serving traffic.

## Managed PostgreSQL

Any PostgreSQL 16+ provider works. The connection string is the only required database setting:

```bash
DATABASE_URL=postgres://user:password@db.example.com:5432/tokenburn?sslmode=require
```

Guidance:

- Use the provider's pooled or direct connection string; TokenBurn opens a small pool (`max: 5`).
- Require TLS (`sslmode=require`) when the database is not on a private network.
- Provision UTF8 encoding. Managed databases normally do this by default.
- Run migrations once per release when using more than one app process:
  `DATABASE_URL=... node scripts/migrate.mjs`.
- Keep automatic backups and point-in-time recovery enabled. See
  [backup-restore.md](./backup-restore.md).

## Migrations

```bash
npm run db:generate                  # create a migration from lib/db/schema.ts
DATABASE_URL=... node scripts/migrate.mjs
```

Migrations are forward-only. Historical `model_pricing` rows are versioned, not overwritten. The
target database must use UTF8; a non-UTF8 cluster such as a Windows `initdb` default of WIN1252
rejects non-Latin text.

For the Compose deployment, migrations run automatically:

```bash
docker compose run --rm app node scripts/migrate.mjs   # run without starting traffic
```

## Moving data from PGlite

If you evaluated TokenBurn 2.4 with the embedded database and want to keep the history:

```bash
DATABASE_URL=postgres://... npx tsx scripts/migrate-pglite-to-postgres.ts
```

The script copies every `public` table in foreign-key order, is safe to re-run, and compares row
counts and cost totals before exiting. See
[deployment.md](./deployment.md#migrating-an-existing-pglite-install).

## Single-instance note

The supported topology is one app process per database. Rate limits use an in-process fallback
unless Upstash Redis is configured, and the provider circuit breaker always stays in process memory.
Do not scale the app horizontally without a shared rate-limit store and an understanding that
circuit state diverges per instance.

## Related

- [Deployment](./deployment.md)
- [Backup and restore](./backup-restore.md)
- [Troubleshooting](./troubleshooting.md)
