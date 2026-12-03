# Changelog

All notable changes are recorded here. TokenBurn uses semantic versioning for the community
release line.

## 2.5.1 — 2026-12-03

Public adoption and developer-experience release. No new product surfaces and no schema migration.

### Added

- Five-minute quick start with a one-command `.env` generator:
  `npm run init:docker -- --demo`.
- Documentation index, PostgreSQL guide, integration guide, pricing/provenance guide, security and
  retention guide, FAQ, and an adoption-measurement proposal.
- Runnable Apache-2.0 example at `examples/usage-report` that sends usage, reads project totals and
  optionally calls the mock gateway. No provider key required.
- Verification record at `docs/verification.md`, separating tested behavior from environment-specific
  claims.
- Fresh 2.5.1 screenshots of the dashboard, analytics and project API-key screen, captured from a
  local Docker install with synthetic data.
- GitHub issue forms, a pull request template, a code of conduct link, and a Node 22/24 CI workflow.
- `usageSource` and `isSynthetic` in `GET /api/v1/events`.
- `usage_source` in the CSV usage export, alongside `is_synthetic`.
- `.gitattributes` pinning `*.sh`, `Dockerfile` and `*.dockerfile` to LF so fresh Windows clones
  can build and start the Compose stack.
- `init:docker` now refuses to run when `NODE_ENV=production`; the documented `--allow-production`
  override is required for an intentional production `.env`.

### Changed

- Version and OpenAPI metadata updated to 2.5.1.
- README rewritten around the five-minute path, verified scope and known limitations.
- OpenAPI schema now declares Apache-2.0, matching `NOTICE`.
- `examples/LICENSE` is now the verbatim Apache-2.0 text (all section markers and the appendix), and
  example sources carry an SPDX identifier.
- License boundaries are explicit: AGPL-3.0-only application and documentation prose, Apache-2.0
  `examples/` and `docs/openapi.yaml` only.
- `GET /api/v1/health` documentation now matches the real response fields (`database`,
  `databaseBackend`, `rateLimitBackend`, `pricing`, `mockProviderEnabled`, `version`).
- The security policy now uses GitHub private vulnerability reporting instead of an unverified
  email address.
- Docker first-run guidance notes that `http://localhost` is treated as a secure context while other
  plain-HTTP origins are not.

### Fixed

- Creating an API key now leaves the one-time token panel visible until the user copies the key
  and selects **Done**. The server action returns the token without revalidating the page, and the
  client refreshes the key list only after the panel is dismissed. The previous "revalidate the
  project list" change did not prevent the client state reset and is corrected here.
- Documentation no longer claims that `GET /events` or CSV exports include provenance fields they did
  not return; both endpoints now return those fields.
- Stale “release candidate / not published” status text removed from the README.
- The quick start now reports the actual health response shape.
- The history secret scan recognises the inert test passwords and fake keys that predate this
  release, without broadening the working-tree allowlist.

### Verified

See [docs/verification.md](docs/verification.md) for the full record.

- TypeScript, ESLint, automated tests and the production standalone build.
- Fresh Docker Compose install on PostgreSQL 16, first-run setup, synthetic ingestion, duplicate
  handling, restart persistence, and `pg_dump`/`pg_restore` into a fresh stack.
- Production dependency audit, secret scan of the tree and history, and the production configuration
  check.

### Not verified

- Live calls to OpenAI, Anthropic, Gemini, Groq or Mistral. The adapters are exercised with fixtures
  and the mock provider; live calls require operator keys and `TOKENBURN_LIVE_SMOKE=1`.
- Invoice-level provider reconciliation.
- A specific TLS proxy, cloud provider or operating-system matrix.
- Horizontal scaling; the supported topology remains one app instance.

### Upgrade notes

Back up PostgreSQL first, then rebuild and restart:

```bash
git pull
docker compose build
docker compose up -d
```

The entrypoint applies pending migrations before serving. This release adds no schema migration and
does not rewrite historical cost data.

## 2.5.0 — 2026-12-03

First free, self-hostable Community edition.

### Added

- Single-organization community shell with first-run administrator setup and no public signup by
  default.
- In-process mock provider for demos and tests. Mock usage is always stored as synthetic and never
  contributes to verified savings.
- Docker Compose deployment with PostgreSQL 16, standalone Next.js output, a non-root runtime,
  migrations before traffic, and private database networking.
- Backup/restore, deployment, security, licensing and troubleshooting documentation.
- Generated demo credentials for `npm run db:seed`; no built-in passwords or API keys.
- AGPL-3.0-only licensing with Apache-2.0 examples and OpenAPI schema.

### Verified

- Production build, typecheck, lint and the automated suite.
- Docker build and startup, first-run setup, synthetic ingestion, duplicate handling, persistence,
  and PostgreSQL backup/restore.
- Secret scan, production audit and production configuration checks.

### Known limitations

- One app instance by default; rate limits and circuit state are per process.
- No hosted service, billing, license server or email password reset.
- No invoice-level reconciliation or security certification.
