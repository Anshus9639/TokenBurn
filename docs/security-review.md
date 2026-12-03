# Security review (TokenBurn 2.5 community edition)

Review date: 2026-12-01. This document records what was checked, what changed for the community
release, and what remains the operator's responsibility. It is not a certification.

## Scope

- Authentication and sessions.
- API key issuance, storage, scoping and revocation.
- Organization isolation and RBAC.
- Provider credential handling.
- Setup and onboarding.
- Logging, exports and retention.
- Network-facing configuration and production boot checks.
- Dependency and license exposure.

Out of scope: host hardening, TLS termination, database administration, backups and physical
security. Those are covered as operator responsibilities in `docs/deployment.md`.

## Findings summary

| Area | Status | Notes |
| --- | --- | --- |
| Fixed demo credentials | **Fixed** | No built-in password or API key. The seed generates random values and stores them in `.data/demo-credentials.json` (0600, gitignored). Production rejects every `DEMO_*` variable. |
| Demo seed in production | **Blocked** | `assertDemoSeedAllowed` plus the boot check refuse `TOKENBURN_DEMO_SEED` in production. |
| Public signup default | **Fixed** | Single-workspace by default; signup requires both `TOKENBURN_TENANCY=multi` and `TOKENBURN_ALLOW_SIGNUP=true`. |
| First-run setup | **Hardened** | One-time token, hashed at rest, rate-limited per IP, invalidated on success, transaction-guarded against concurrent setup. |
| Password storage | OK | scrypt with per-user salt. Constant-time verification. |
| Sessions | OK | HttpOnly, SameSite=Lax, Secure in production, hashed server-side, revocable. |
| API keys | OK | SHA-256 hash at rest, prefix/last-four display, project and environment scoped, revocation checked on every request, per-key rate limit. |
| Tenant isolation | OK | Every query is org-scoped; key authentication re-checks that project/environment belong to the key's org; tests cover cross-org reads and writes. |
| Provider credentials | OK | AES-256-GCM with `ENCRYPTION_KEY`; UI exposes only last four characters; decryption failure is treated as unavailable. |
| Logging | OK | Structured JSON; credential-shaped strings and sensitive field names redacted; setup token logged as `setupCode`. |
| CSV export | OK | Formula-injection neutralization and `is_synthetic` labelling. |
| Event metadata limits | **Fixed** | `tags` ≤32 pairs (key ≤64, value ≤256 chars); `metadata` ≤64 keys, ≤8 KB JSON, ≤4 levels deep; reserved keys rejected; raw prompt text never persisted (only length and hash). |
| CSRF | Acceptable | Server Actions use Next.js same-origin action checks; session cookie is SameSite=Lax; `returnTo` only accepts same-origin paths. No state-changing GET routes. |
| Production configuration | Hardened | `npm run check:prod` fails on weak secrets, missing database, demo settings and unsafe signup. |
| Secrets in repository | **Fixed** | `npm run secret:scan` covers tracked files; history contains pre-2.5 demo placeholders that were never real and is explicitly documented. |
| Dependency licenses | Reviewed | No GPL/AGPL/SSPL dependency; one LGPL image-optimisation binary noted. See `docs/licensing.md`. |
| Dependency advisories | Production clean | `npm audit --omit=dev` reports 0 vulnerabilities. 4 moderate dev-only advisories remain in `esbuild` via `drizzle-kit` tooling; not in the production image. See `docs/licensing.md`. |
| Mock provider | Contained | Off by default, no credential, in-process only, synthetic provenance, hidden from automatic routing, excluded from verified pricing and realized savings. |

## Authentication and sessions

- Passwords are hashed with scrypt and a per-user random salt; comparison is constant-time.
- Session tokens are 32 random bytes. The cookie is `__Host-tb_session` in production
  (Secure, Path=/, no Domain) and `tb_session` in development. Both are HttpOnly and
  SameSite=Lax; the unprefixed name is still read so upgrades do not sign users out. Only the
  token hash is stored in the database.
- `requireSession` resolves the user and membership on every request; revoked sessions fail.
- Login is rate-limited per IP and per account; setup is limited per IP.
- There is no password-reset email flow in the community edition. Operators with database access
  can reset a password manually; document that in your runbook.

## API keys

- Plaintext keys are shown once at creation. The database stores `sha256(key)` plus a prefix and
  last four characters.
- Keys are bound to one project and, when present, one environment. Ingestion and the gateway
  reject a conflicting caller-supplied environment (`environment_forbidden`).
- Revocation is checked on every request. A revoked key cannot authenticate.
- The default limit is 300 requests/minute per key. Without Upstash the limiter is per process;
  with Upstash it is shared. A configured-but-unreachable Upstash makes production fail closed.

## Tenant isolation and RBAC

- Every table that holds tenant data carries `org_id`, and every read/write path filters on it.
- API-key authentication verifies that the key's project and environment belong to the key's
  organization before returning a context.
- Server actions call `requireAction(permission)` and write audit entries for sensitive changes.
- The RBAC matrix is unit-tested for owner, admin, member and viewer.
- Cross-organization access attempts are covered by tests (`tests/security.test.ts`).

## Provider credentials

- Stored per organization with AES-256-GCM. The key comes from `ENCRYPTION_KEY`.
- Rotating `ENCRYPTION_KEY` makes existing credentials unreadable; they must be re-saved. The app
  treats undecryptable credentials as unavailable rather than crashing.
- Operator environment keys (`OPENAI_API_KEY` and friends) are process-wide. In multi-tenant mode
  they are shared by every organization on the instance; store credentials per organization if
  that is not acceptable.
- Credentials are never written to logs, audit entries or API responses.

## Setup and onboarding

- `/setup` is reachable only while no user exists.
- The setup token is generated at first boot, written to a `0600` file and logged once. Only its
  SHA-256 hash is stored. An operator-supplied `TOKENBURN_SETUP_TOKEN` wins and must be at least 16
  characters in production.
- A missing or stale token file rotates the token while setup is pending, so the operator is not
  locked out. The token is deleted after setup.
- `provisionAccount` re-checks "no users" inside a transaction and claims a unique marker, so two
  concurrent setup requests cannot both create an owner.
- The login page only shows a demo shortcut when both `DEMO_EMAIL` and `DEMO_PASSWORD` are set in a
  non-production environment.

## Logging, retention and privacy

TokenBurn stores normalized usage metadata, not raw prompts. `promptText` is accepted by the
ingestion schema for compatibility but only a prompt hash is persisted by the normal paths; do not
send raw prompts if you do not want them processed in memory.

Default retention is **indefinite**; the community edition does not delete data automatically.
Recommended operator policy:

| Data | Suggested retention | Notes |
| --- | --- | --- |
| `usage_events` | 90–365 days | Aggregate or export before pruning. Costs are historical and immutable. |
| `gateway_requests` | 30–180 days | Contains routing decisions, token counts and costs, not prompts. |
| `audit_logs` | 1–2 years | Security-relevant; restrict access. |
| Sessions | 30 days | Expired sessions should be deleted by a scheduled job. |
| Application logs | 7–30 days | Keep request IDs for incident correlation; redact before shipping off-host. |
| Backups | Per policy | Encrypt at rest; test restore regularly. |

Pruning is deliberately manual: a wrong cascade can destroy cost history. Use SQL with a date
cutoff, keep a backup, and never delete the pricing rows that historical events reference.

Logs are one JSON line per event. Field names matching key/token/secret/password/credential are
redacted by name, and credential-shaped strings are redacted by shape. Request bodies and
authorization headers are never logged. Boot logs contain the one-time setup token until setup
completes; treat them as sensitive.

## CSRF and browser security

- State-changing operations are Server Actions or POST API routes. Next.js validates the action
  origin; the session cookie is SameSite=Lax.
- Login `returnTo` accepts only same-origin absolute paths, preventing open redirects.
- Security headers (CSP, nosniff, frame-ancestors, referrer policy, permissions policy, COOP) are
  set globally in `next.config.ts`.
- CSV export is session-authenticated and neutralizes spreadsheet formulas.

## Secret handling

- `.env.local`, `.data/` and backups are gitignored.
- `npm run secret:scan` walks tracked files and flags private keys, provider key prefixes, TokenBurn
  keys, cloud access keys, Slack tokens and generic credential assignments. Placeholder markers
  (`placeholder`, `example`, `not-a-real`) are allowed.
- `npm run secret:scan -- --history` scans patches in git history. The initial commit predates the
  community cleanup and contains inert demo values; git history was intentionally not rewritten.
  Those values never authenticated against a provider or TokenBurn deployment and are removed from
  the working tree and every release artifact.
- A leaked real key must be rotated at the provider. Rotating `ENCRYPTION_KEY` is not a substitute.

## Remaining risks and operator responsibilities

1. **Single instance by default.** In-memory rate limits and circuit state are per process. Use one
   instance, or configure Upstash and understand that circuit state stays local.
2. **No external audit or certification.** The project is not SOC 2 / ISO 27001 certified.
3. **No password reset email.** Recovery requires database access or a manual admin procedure.
4. **Unverified pricing estimates.** OpenAI, Anthropic and Mistral catalog rows may be estimates.
   Verified savings only count provider-reported usage with a verified baseline. Do not use the
   numbers for invoicing without `docs/financial-reconciliation.md`.
5. **Mock provider in production.** Allowed but warned. Disable it before serving real customers.
6. **Backups and TLS.** Not provided by the application. Terminate TLS at a trusted proxy and test
   restores.
7. **Dependency drift.** Re-run `npm audit`, the license inventory and the secret scan before every
   release. Production currently has no audit findings; the remaining dev-only esbuild advisories
   are tooling-only and documented in `docs/licensing.md`.
8. **LLM provider behavior.** Prompt injection, provider-side logging and model errors are outside
   TokenBurn's control.

## Release gate

Before publishing or deploying a release candidate:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run secret:scan -- --history
NODE_ENV=production DATABASE_URL=... AUTH_SECRET=... ENCRYPTION_KEY=... npm run check:prod
docker compose build
docker compose up -d && curl -fsS http://localhost:3000/api/v1/health
```

The container runs as a non-root user, excludes `.env`/`.data`/`node_modules`/`.next` from the build
context, publishes no database port, and applies migrations before serving traffic. Restore drills
are documented in `docs/backup-restore.md`.

Last executed end to end on 2026-12-03 (Docker Engine 29.10.1, Compose v5.8.1) for the 2.5.1
release candidate; the recorded results are in `docs/verification.md` and
`docs/opensource-2.5-assessment.md` section 13.7.

All checks must pass. Any exception must be written down in this document with an owner and an
expiry date.
