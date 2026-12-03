# TokenBurn 2.5 - Open-source transformation assessment

Status: **review gate**. This document is the Phase 1 deliverable and the proposed
architecture for Phases 2-7. No application code, schema, dependency, or deployment file
has been changed. Implementation should start only after the review decisions in section
13 are approved.

Baseline inspected: 2026-12-01, `package.json` version `2.4.0`, git commit `4982e71`
plus the existing uncommitted working-tree changes.

Baseline verification executed for this assessment:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm test` | 150 tests, 145 passed, 5 skipped (live-provider opt-in), 0 failed |
| `npm run build` | Pass; 15 pages, 7 API routes |
| Docker availability | Docker 29.9.3 and Compose 5.7.1 are available; no Docker image has been built for TokenBurn yet |

---

## 0. Executive recommendation

Keep TokenBurn as **one Next.js application process plus PostgreSQL**. Do not split the
gateway, analytics, pricing or governance into separate services. The current code base is
already close to a community edition: it is a single deployable that owns ingestion,
pricing, gateway routing, analytics and governance in one Postgres database.

The work is therefore packaging and product-boundary work, not a rewrite:

1. Add a first-run administrator flow and disable public signup by default.
2. Make the existing multi-tenant schema safe for a single-org self-hosted default.
3. Add a clearly labelled local mock provider and a first-event onboarding path.
4. Add Docker Compose, migrations, health checks, backup/restore and community docs.
5. Remove demo defaults, add a license and security policy, and run a publication gate.
6. Keep all existing core modules and tests intact; no feature is removed to make the
   community edition.

Recommended edition and license split:

- **Community edition:** self-hosted single-instance core with all current ingestion,
  pricing, gateway, analytics, budgets, basic governance and optimization features.
- **Core license:** AGPL-3.0-only for the server application; Apache-2.0 for SDKs,
  examples and API schemas. If maximum adoption is more important than protecting against
  a hosted copy, Apache-2.0 for everything is a valid alternative. This is a business and
  legal decision, not a technical one (see section 7).
- **Future commercial edition:** managed hosting and enterprise controls only. Do not add
  billing or entitlement code in 2.5.

---

## 1. Current architecture

### 1.1 Runtime shape

```
Browser (Next.js App Router, React 19)
        |
        | server actions + session cookie
        v
Next.js server (Node runtime)
  app/(app)/*                    authenticated dashboard
  app/api/v1/events              usage ingestion (project key)
  app/api/v1/usage               usage aggregates (project key)
  app/api/v1/models              pricing catalog (project key)
  app/api/v1/route               preflight routing (project key)
  app/api/v1/chat/completions    OpenAI-compatible gateway (project key)
  app/api/v1/health              readiness probe
  app/api/export/usage           CSV export (session)
        |
        v
lib/ core
  auth, crypto, api-response, log, env, cache, shutdown
  ingest, pricing, pricing-db, governance, analytics, coach, studio
  gateway/* (selection, estimate, transport, record, savings, rollout, circuit)
  providers/* (OpenAI, Anthropic, Gemini, Groq, Mistral)
        |
        v
PostgreSQL (production) or embedded PGlite (development/tests)
```

There is no queue, worker, object store, payment system, email service, auth SaaS, or
separate frontend. Provider calls are synchronous outbound HTTP from the gateway. The
coach optionally calls OpenAI for a narrative layer and falls back to deterministic rules.

### 1.2 Data model

26 tables in `lib/db/schema.ts`:

- identity: `users`, `organizations`, `memberships`, `sessions`
- attribution: `projects`, `environments`, `features`, `api_keys`
- cost: `providers`, `model_pricing`, `usage_events`, `budgets`
- operations: `alert_rules`, `alerts`, `recommendations`
- routing: `routing_policies`, `gateway_requests`, `routing_holds`
- evaluation: `model_evaluations`, `evaluation_results`, `routing_rollouts`,
  `rollout_shadow_samples`, `approval_requests`
- governance/audit: `audit_logs`, `reports`, `app_meta`

Every tenant-owned table carries `org_id` except `users` (global identity),
`model_pricing` (global catalog), and `app_meta` (deployment metadata). App-level queries
and actions scope by `org_id`; there is no PostgreSQL row-level security.

### 1.3 Deployment assumptions today

- Production requires `DATABASE_URL`; the embedded PGlite fallback is rejected in
  production (`lib/env.ts`, `lib/db/client.ts`).
- Migrations run at boot unless `RUN_MIGRATIONS_ON_BOOT=false`.
- Redis is optional. Without it, rate limits and circuit breakers are per process.
  `UPSTASH_REDIS_REST_URL` is a hosted REST interface, not a generic Redis URL.
- `TRUST_PROXY` is automatically enabled when `VERCEL` is present; otherwise the operator
  must set it for a reverse proxy.
- Demo seeds are explicit (`npm run db:seed`) and refused in production.
- There is no Dockerfile, Compose file, setup wizard, license, security policy, API
  specification, SDK, example application, or CI workflow.

---

## 2. Phase 1 findings

### 2.1 Components suitable for open-source distribution

All of the core is suitable and should remain in the community edition:

- Usage ingestion (`lib/ingest.ts`, `app/api/v1/events`)
- Provider adapters and normalized usage (`lib/providers/*`)
- Versioned pricing and cost engine (`lib/pricing.ts`, `lib/pricing-db.ts`)
- OpenAI-compatible gateway (`app/api/v1/chat/completions`, `lib/gateway/*`)
- Routing policies, fallbacks, approval gates, shadow/canary rollouts and evaluations
- Usage analytics and request explorer (`lib/analytics.ts`, `app/(app)/analytics`)
- Project/feature/environment attribution
- Budgets, alerts, basic governance, audit trail
- Optimization insights and the deterministic rules coach
- Developer dashboard, API explorer, CSV export
- PostgreSQL migrations and the test suite

The large synthetic seed (`lib/db/seed.ts`) can ship as an optional development fixture,
but it must be explicitly invoked, clearly labelled, and never part of a production boot.

### 2.2 Components tightly coupled to the current SaaS deployment

These need configuration or copy changes, not removal:

| Area | Coupling | Change needed |
| --- | --- | --- |
| Provisioning | Public `/signup` is the only way to create the first organization | Add first-run setup, disable signup by default |
| Tenancy UI | Org switcher, `plan` display (`scale`), "multi-tenant" marketing | Add single-org community mode; display edition, not a billing plan |
| Demo | Fixed demo credentials and a fixed demo API key in code, README and scripts | Generate or require explicit demo credentials; remove the fixed key |
| Hosting | Vercel auto-detection in `trustProxyHeaders`; managed Postgres assumed | Document Docker/reverse-proxy setup; validate `TRUST_PROXY` |
| Rate limiting | Upstash REST is the only shared backend | Keep optional; document single-instance limitation; no Redis requirement |
| Marketing | Landing page promotes a hosted demo, a synthetic testimonial and "No provider traffic leaves through TokenBurn" | Rewrite for self-hosting; remove or correct unsupported trust claims |
| Deployment | No container or standalone output | Add Docker/Compose and `output: "standalone"` |
| Release | `private: true`, no license, no contribution/security policy | Add license and community files; keep the package private if not publishing to npm |

### 2.3 Features requiring external paid services

| Feature | External service | Required? | Fallback |
| --- | --- | --- | --- |
| Real LLM completions | OpenAI, Anthropic, Gemini, Groq or Mistral | No | Mock provider, preflight `/api/v1/route`, or ingestion only |
| Coach narrative | OpenAI (`ai` + `@ai-sdk/openai`) | No | Deterministic rules-based findings in `lib/coach.ts` |
| Shared rate limiting / multi-instance | Upstash Redis REST | No | Per-process memory; single instance only |
| Durable production database | PostgreSQL (self-hosted or managed) | Yes for production | Embedded PGlite is development/test only |
| TLS/reverse proxy | Operator-provided | Recommended | Direct HTTP for a trusted local network only |

No payment, email, object storage, analytics SaaS, feature-flag SaaS or auth SaaS is
required. That is a strong position for a free community edition.

### 2.4 Features that can work entirely on local infrastructure

- PostgreSQL in Docker and all migrations
- Ingestion, pricing, analytics, budgets, alerts, governance, audit
- OpenAI-compatible gateway with a local mock provider
- Rules-based optimization insights
- CSV export and local API docs
- Session auth with scrypt and local cookies
- Optional provider credentials stored encrypted in Postgres

The only local-only caveat is multi-instance rate limiting: the current shared backend is
Upstash's hosted REST API. A single self-hosted instance does not need it.

### 2.5 Security risks in a public repository

Detailed findings and severities are in section 6. The publication blockers are:

1. Fixed demo credentials and a fixed demo API key in source, README and scripts.
2. Public signup enabled with no first-run administrator gate.
3. Live provider keys exist in the local untracked `.env.local`; they are gitignored and
   are not in the single current commit, but they must not enter an archive, image or
   release artifact.
4. No license, security disclosure policy or contribution policy.
5. `TRUST_PROXY` is automatic on Vercel and must be explicitly configured for a
   self-hosted reverse proxy.
6. Operator-level provider environment keys are shared by every organization in the
   process, which is acceptable for a single-tenant community deployment but not for a
   multi-tenant hosted service.
7. Audit logs and request metadata have no retention policy.
8. The login page makes a trust claim that is contradicted by the gateway's outbound
   provider calls.

### 2.6 Dependencies and license obligations

Direct production dependencies are permissive:

| License | Packages |
| --- | --- |
| MIT | Next.js, React, Radix UI, Recharts, Sonner, Tailwind Merge, Zod, Framer Motion, Drizzle Kit, TypeScript, PostCSS, ESLint and most transitive packages |
| Apache-2.0 | `ai`, `@ai-sdk/openai`, `@electric-sql/pglite`, `drizzle-orm`, `class-variance-authority` |
| ISC | `lucide-react` |
| OFL-1.1 / SIL OFL | `@fontsource/jetbrains-mono`, `geist` |
| Unlicense | `postgres` |

Notable transitive licenses:

- `sharp` / `@img/sharp-libvips-*` are **LGPL-3.0-or-later** (via Next.js image
  optimization). Keep the license notices and the ability to replace the library.
- `axe-core` is **MPL-2.0** but comes through the dev-only
  `eslint-config-next` -> `eslint-plugin-jsx-a11y` chain.
- No GPL/AGPL/SSPL dependency was found in the installed tree, so an AGPL-3.0 core is
  compatible. This is not a legal opinion; run a license-checker and have counsel review
  the final distribution.

### 2.7 Existing single-tenant and multi-tenant assumptions

The schema is genuinely multi-tenant:

- `organizations` + `memberships` + `sessions.active_org_id`
- Every project, key, usage event, budget, policy, alert, audit row and gateway row is
  scoped by `org_id`
- API keys bind to one organization, one project and optionally one environment
- RBAC is role-based per organization (`owner`, `admin`, `member`, `viewer`)
- The app has tenant-isolation tests for analytics, project pages and cross-org keys

The deployment is not consistently multi-tenant:

- Public signup lets any visitor create an organization.
- Operator environment provider keys are shared across all organizations.
- The org switcher and `plan` display assume a hosted workspace directory.
- There is no per-tenant data retention, export or deletion workflow.
- There is no PostgreSQL RLS; all isolation depends on application query construction.

For 2.5, keep the schema multi-tenant but make the **default deployment single-org**:
one organization created by the first-run owner, no public signup, no org switcher unless
explicitly enabled. This preserves all existing tenant isolation and avoids a destructive
schema refactor.

---

## 3. Proposed community edition architecture

### 3.1 Principles

1. **One process, one database.** No microservices. PostgreSQL is the only required
   infrastructure. Redis is optional and never required for a single instance.
2. **Preserve the core.** The gateway, cost engine, adapters, governance and analytics
   stay in place. Community mode is configuration and presentation, not a fork.
3. **Local-first.** The product must be useful with no external account: setup, create a
   project, create a key, send a synthetic mock event, see it priced and attributed.
4. **Truthful provenance.** Mock usage is always `provider: "mock"`, `is_synthetic: true`,
   `usageSource: "synthetic"`, labelled in the UI and excluded from verified pricing.
5. **No accidental exposure.** No default production credentials. Setup is protected by a
   one-time token and only exists before the first user. Demo and mock modes are explicit.
6. **Open core, clean boundary.** The community edition is complete for its scope. Future
   commercial capabilities live outside the community runtime and are not stubbed with
   fake enterprise UI.

### 3.2 Component map for 2.5

| Component | Community edition | Notes |
| --- | --- | --- |
| TokenBurn Core | Yes | Existing Next.js app |
| Usage ingestion API | Yes | `/api/v1/events`, batch and idempotent |
| Provider adapters | Yes | OpenAI, Anthropic, Gemini, Groq, Mistral |
| OpenAI-compatible gateway | Yes | `/api/v1/chat/completions`; preflight `/api/v1/route` |
| Pricing engine | Yes | Versioned catalog, draft/publish/retire |
| Usage analytics | Yes | Dashboard, analytics, request explorer, CSV |
| Project attribution | Yes | Projects, environments, features, keys |
| Budget management | Yes | Soft and hard budgets, thresholds |
| Basic governance | Yes | RBAC, allow/block lists, approvals, audit, alerts |
| Optimization insights | Yes | Rules-based coach; optional OpenAI narrative |
| Developer dashboard | Yes | Existing surfaces |
| First-run setup | New | One owner, first project, first key, optional first event |
| Mock provider | New, local-only | Deterministic, synthetic-labelled |
| Shared rate limiting | Optional | Upstash only; single-instance memory otherwise |
| Managed hosting, SSO, org-wide reporting | Future commercial | Not in the community runtime |

### 3.3 Tenancy modes

Introduce a small configuration layer, not a schema change:

- `TOKENBURN_TENANCY=single` (default for community): one organization; setup creates the
  owner; org switching and organization creation are hidden; `/signup` is disabled.
- `TOKENBURN_TENANCY=multi`: existing behavior for teams that intentionally run multiple
  organizations. Public signup remains off unless `TOKENBURN_ALLOW_SIGNUP=true`.
- `TOKENBURN_ALLOW_SIGNUP=false` by default in all production deployments. A self-hosted
  admin can create members from Settings or enable signup deliberately.
- All queries continue to filter by `org_id`. Do not remove tenant scoping or the
  isolation tests.

This preserves the current multi-tenant implementation while giving indie developers the
simple single-workspace experience.

### 3.4 First-run administrator setup

New route: `app/setup/page.tsx`, new action: `lib/actions/setup.ts`, new helper:
`lib/setup.ts`.

Flow:

1. On boot, if `users` is empty, the app is in `setup_required` state. `/login`,
   `/signup` and authenticated routes redirect to `/setup`.
2. The setup page requires a one-time token:
   - read `TOKENBURN_SETUP_TOKEN` if the operator supplied one; otherwise generate a
     random token at first boot and write it to `.data/setup-token` with owner-only
     permissions, and log it once (never the admin password).
   - store only a hash of the token in `app_meta` (`setup.token_hash`) and invalidate it
     after success.
3. The form collects owner name, email, password, organization name and timezone.
   Password rules reuse the existing 10-character minimum; no default password exists.
4. `provisionAccount` (already transactional) creates the organization, owner, first
   project, production/development environments, initial budget and audit entry.
5. The setup route is disabled permanently once any user exists. Re-check inside the
   transaction and use an advisory lock or unique constraint so two concurrent setup
   requests cannot both win.
6. Rate-limit the setup endpoint by IP and token. Use constant-time token comparison.
7. Log `setup.started`, `setup.completed` and `setup.rejected` without secrets.

If the operator wants automation, they can set `TOKENBURN_SETUP_TOKEN` and POST the setup
form; there is no default admin account.

### 3.5 Mock provider

Do not add a second service. Add a local-only provider implementation:

- Extend `ProviderId` with `mock` only when `TOKENBURN_MOCK_PROVIDER=1` (or keep the type
  but hide it from the catalog and settings when disabled).
- Add deterministic models, for example `mock/echo-small` and `mock/echo-large`.
- Gateway responses are OpenAI-shaped and include a visible
  `x-tokenburn-synthetic: true` response header plus a `tokenburn.mock` response field.
- Usage is written with `provider: "mock"`, `usageSource: "synthetic"`,
  `isSynthetic: true`, and a distinct `source: "mock"` pricing row.
- Mock pricing rows are never counted as verified and are excluded from the real catalog
  by default.
- The UI labels every mock event and the mock provider itself. The dashboard must show
  the count of synthetic rows in the selected range, not only an organization-level
  `dataMode` badge.
- Mock mode is off by default. In production, requiring `TOKENBURN_MOCK_PROVIDER=1` is an
  explicit operator decision; boot logs a warning and the UI shows a persistent "Mock
  provider enabled - all mock usage is synthetic" banner.
- Never use a real provider name for mock traffic. Never set `usageSource` to
  `provider_reported` for mock completions.

The first successful event uses `mock`, not a fake OpenAI event. That satisfies the
requirement that mock usage never appears as real provider usage.

### 3.6 Configuration surface

Proposed community environment variables:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | production | none | PostgreSQL connection |
| `AUTH_SECRET` | production | dev fallback | Session signing; at least 32 chars |
| `ENCRYPTION_KEY` | production | dev fallback | Base64 32-byte AES-256-GCM key |
| `TOKENBURN_BASE_URL` | recommended | `http://localhost:3000` | Links in docs/setup |
| `TOKENBURN_TENANCY` | no | `single` | `single` or `multi` |
| `TOKENBURN_ALLOW_SIGNUP` | no | `false` | Explicit opt-in to public signup |
| `TOKENBURN_SETUP_TOKEN` | no | generated | One-time setup token |
| `TOKENBURN_MOCK_PROVIDER` | no | `false` | Enable the labelled mock provider |
| `TOKENBURN_DEMO_MODE` | no | `false` | Enable explicit demo tooling only |
| `TRUST_PROXY` | behind proxy | `false` | Trust forwarded IP headers |
| `RUN_MIGRATIONS_ON_BOOT` | no | `true` | Migration execution |
| `UPSTASH_REDIS_REST_URL` / `_TOKEN` | no | unset | Shared rate limiting, optional |
| Provider keys | no | unset | Operator-level gateway credentials |

Validation rules to add:

- `TOKENBURN_TENANCY` must be `single` or `multi`.
- `TOKENBURN_ALLOW_SIGNUP=true` in production logs a warning and requires an explicit
  `TOKENBURN_TENANCY=multi`; otherwise fail fast.
- `TOKENBURN_MOCK_PROVIDER=1` in production logs a prominent warning; it never changes
  provenance to `provider_reported`.
- Demo variables are rejected in production, as today, but the example file must no
  longer set them.
- `TOKENBURN_BASE_URL` must be an absolute http(s) URL.
- Existing checks for `AUTH_SECRET`, `ENCRYPTION_KEY`, `DATABASE_URL`, `PGLITE_DATA_DIR`,
  Upstash pairing and `TRUST_PROXY` remain.

### 3.7 Data provenance

Current behavior is good and must remain:

- `usage_events.usage_source` and `is_synthetic` are persisted per event.
- `analytics` exposes `isSynthetic` and the request explorer displays a Synthetic badge.
- CSV export includes `is_synthetic`.
- Realized savings are only computed for provider-reported/reconciled usage.

Gaps to close in 2.5:

- The sidebar data-mode badge is organization-level and can say "Live" while synthetic
  mock rows exist in the same range. Add a range-level synthetic count or a mixed-data
  indicator derived from the event store.
- Gateway record code currently types `usageSource` as `provider_reported | estimated`;
  add `synthetic` and set it for mock completions.
- Do not count mock rows in "verified provider" statistics or in real savings.

---

## 4. Proposed repository structure

Keep the current layout. Do not convert to a monorepo until there is a real second
package to publish.

```
tokenburn/
  app/
    (app)/                      existing dashboard surfaces
    api/v1/                     existing ingestion, usage, models, route, gateway, health
    api/export/usage/           existing CSV export
    login/                      sign-in
    signup/                     gated signup (disabled by default in production)
    setup/                      NEW first-run administrator wizard
  components/                   existing design system and feature clients
  lib/
    actions/                    existing actions + setup.ts
    db/                         schema, client, seed
    gateway/                    routing, transport, record, rollouts, evaluation
    providers/                  adapters + runtime + NEW mock provider
    community/                  NEW edition/config helpers (tenancy, signup, mock)
    setup.ts                    NEW bootstrap/token logic
    ingest.ts, pricing*.ts, governance.ts, analytics.ts, coach.ts, auth.ts
  drizzle/                      forward-only migrations
  tests/                        node:test suites + NEW setup/mock/community tests
  scripts/                      seed, reset, migrate, pg-verify, security checks
  deploy/
    Dockerfile                  NEW multi-stage production image
    docker-compose.yml          NEW app + PostgreSQL, no Redis
    entrypoint.sh               NEW setup token and process start
    .env.community.example      NEW safe sample configuration
  docs/
    opensource-2.5-assessment.md  THIS document
    self-hosting.md             NEW install, upgrade, operations
    backup-restore.md           NEW backup and restore runbook
    api.md / openapi.yaml       NEW developer API contract
    troubleshooting.md          NEW common failures
    security-review.md          NEW publication checklist (optional split)
  examples/
    openai-node/                NEW OpenAI SDK pointed at the gateway
    ingest-fetch/               NEW dependency-free event ingest example
  sdk/                          OPTIONAL later; not required for 2.5
  .github/
    workflows/ci.yml            NEW typecheck/lint/test/build/Postgres/Docker
    ISSUE_TEMPLATE/             NEW bug/feature templates
    PULL_REQUEST_TEMPLATE.md    NEW
  LICENSE                       NEW
  CONTRIBUTING.md               NEW
  SECURITY.md                   NEW
  CODE_OF_CONDUCT.md            NEW
  THIRD_PARTY_NOTICES.md        NEW generated notices
  .dockerignore                 NEW
  README.md                     rewritten for community quickstart
```

There is intentionally no `services/` directory, no message broker, no worker, and no
Redis requirement.

---

## 5. Files requiring modification

This is the expected implementation surface. Exact edits should be made in small,
verifiable phases, not in one large refactor.

### 5.1 New files

| File | Purpose |
| --- | --- |
| `app/setup/page.tsx` | First-run administrator wizard |
| `lib/actions/setup.ts` | Setup server action, validation, rate limiting |
| `lib/setup.ts` | Setup state, one-time token, first-user checks |
| `lib/community/config.ts` | Edition, tenancy, signup and mock configuration |
| `lib/providers/mock.ts` | Deterministic mock adapter/normalization |
| `tests/setup.test.ts` | First-run gating, token, rollback, concurrency |
| `tests/mock-provider.test.ts` | Deterministic usage, synthetic provenance, no real provider call |
| `tests/community-config.test.ts` | Safe defaults, production validation, no accidental demo |
| `deploy/Dockerfile` | Production image, non-root, standalone output |
| `deploy/docker-compose.yml` | App + PostgreSQL, volumes, health checks |
| `deploy/entrypoint.sh` | Setup token handling and process start |
| `deploy/.env.community.example` | Safe sample environment |
| `scripts/migrate.mjs` | Explicit migration command for containers/releases |
| `scripts/security-check.ts` | Pre-publication configuration and secret checks |
| `docs/self-hosting.md` | Install, upgrade, operations |
| `docs/backup-restore.md` | Backup and restore runbook |
| `docs/api.md`, `openapi.yaml` | Developer API contract |
| `docs/troubleshooting.md` | Common failures and fixes |
| `examples/openai-node/*` | OpenAI SDK gateway example |
| `examples/ingest-fetch/*` | Dependency-free ingestion example |
| `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `THIRD_PARTY_NOTICES.md` | Open-source governance |
| `.github/workflows/ci.yml`, issue/PR templates | Contribution workflow |

### 5.2 Existing files

| File | Change | Risk |
| --- | --- | --- |
| `package.json` | Version 2.5.0, license/repository metadata, `db:migrate`, `check:prod`, `licenses`, Docker-safe scripts; keep `private: true` unless publishing npm packages | Low |
| `package-lock.json` | Regenerate only for real dependency changes; do not churn otherwise | Low |
| `next.config.ts` | `output: "standalone"`, ensure `drizzle/` is traced into the standalone image, add HSTS in production after TLS is confirmed | Medium; verify build and container |
| `instrumentation.ts` | Keep fail-fast env validation; add community config validation and a one-time setup log | Low |
| `lib/env.ts` | Add tenancy, signup, mock, base URL checks; keep existing production checks | Medium; tests |
| `lib/demo.ts` | Remove fixed password and fixed API key; require explicit demo mode; generate random values; never allow production | High security relevance |
| `lib/db/seed.ts` | Generate demo credentials and key at seed time, print once, keep all rows synthetic, no static key | High security relevance |
| `scripts/seed.ts` | Print generated credentials once; refuse production | Low |
| `scripts/pg-verify.ts` | Remove the static demo key; use a generated key or env | Low |
| `lib/db/client.ts` | Keep PGlite/Postgres switch; ensure catalog seeding includes mock only when enabled | Medium |
| `lib/pricing.ts` / `lib/pricing-db.ts` | Add clearly separated mock pricing; never count mock as verified | Medium |
| `lib/providers/types.ts`, `index.ts`, `runtime.ts`, `env-keys.ts` | Add mock provider; keep real adapters unchanged | Medium |
| `lib/gateway/transport.ts` | Branch mock completion; keep real provider transport untouched | Medium |
| `lib/gateway/record.ts` | Support `synthetic` usage source and mark mock gateway rows | Medium |
| `lib/ingest.ts` | Accept mock provider only when enabled; force synthetic for mock | Medium |
| `lib/auth.ts` | Setup redirect/state helper; optional session/cookie hardening | Medium |
| `app/login/page.tsx` | Remove default demo credentials, add setup/first-run link, correct provider-traffic claim | Low |
| `app/signup/page.tsx` | Gate on `TOKENBURN_ALLOW_SIGNUP`; redirect or show disabled state | Low |
| `lib/actions/auth.ts` | Enforce signup gate; add setup completion path if needed | Medium |
| `app/page.tsx` | Community landing page; remove hosted-demo CTA, static demo credentials and unsupported claims | Low |
| `components/auth-form.tsx` | Demo shortcut only when explicitly enabled; no pre-filled production credentials | Low |
| `app/(app)/layout.tsx` | Redirect to setup when no users; pass edition/tenancy; hide org switching in single mode | Medium |
| `components/app-shell.tsx` | Replace `plan` display with edition; hide switcher in single mode; add synthetic-data indicator | Medium |
| `app/(app)/settings/page.tsx` | Edition instead of plan; add member creation for self-hosted admins; hide mock provider unless enabled | Medium |
| `lib/actions/settings.ts` | Create-member flow; keep RBAC and audit; no billing | Medium |
| `lib/onboarding.ts` | Use `community` edition; setup provisioning; keep transaction and slug retry | Medium |
| `lib/constants.ts`, `components/brand/provider-logo.tsx` | Mock provider label/logo; community navigation copy | Low |
| `README.md` | Rewrite quickstart, self-hosting, API, security, license; remove demo defaults | Medium |
| `docs/deployment.md` | Update for Docker, Compose, no-Redis mode, backup/restore | Medium |
| `docs/beta-onboarding.md` | Replace beta sign-up path with first-run setup | Low |
| `docs/financial-reconciliation.md` | State that mock pricing is not verified and never invoice-reconciled | Low |
| `tests/demo-safety.test.ts` | Expect no fixed defaults; test explicit demo only | Medium |
| `tests/production-safety.test.ts` | Add community config validation | Low |
| `tests/onboarding.test.ts` | Setup provisioning and single-org behavior | Medium |
| `tests/security.test.ts` | Setup route isolation, synthetic provenance, no cross-org leakage | Medium |
| `tests/pricing-workflow.test.ts` | Mock rows excluded from verified/real catalog | Low |
| `.env.example` | Safe blank template; no demo seed, password or API key | High security relevance |
| `.gitignore` / `.dockerignore` | Ignore env files, dumps, backups, local data; exclude `.env.local`, `.data`, `.next` from images | High security relevance |

No changes are planned to the cost math, real provider adapters, governance enforcement,
analytics query semantics, or the route shapes. Those are explicitly preserved.

---

## 6. Security and open-source audit

Severity: **S1 blocker**, **S2 high**, **S3 medium/low**.

| ID | Sev | Finding | Evidence | Remediation | Phase |
| --- | --- | --- | --- | --- | --- |
| S1 | S1 | Fixed demo password and fixed demo API key are shipped in source and docs | `lib/demo.ts`, `lib/db/seed.ts`, `scripts/pg-verify.ts`, `README.md`, `app/page.tsx` | Delete fixed values; generate a random demo password and key at seed time, print once; remove from README/landing; seed refuses production | 2.5c |
| S2 | S1 | `.env.example` enables demo seeding and sets demo credentials | `.env.example` | Blank, safe template; explicit `TOKENBURN_DEMO_MODE=1` and no default password | 2.5c |
| S3 | S1 | Public signup is the only provisioning path and is always on | `app/signup/page.tsx`, `lib/actions/auth.ts` | First-run setup; `TOKENBURN_ALLOW_SIGNUP=false` default; admin-created members | 2.5a |
| S4 | S1 | No license or security disclosure policy | repository root | Add `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`; publication gate | 2.5d |
| S5 | S2 | Live provider keys exist in untracked `.env.local` | local workspace; gitignored | Confirm not tracked; add `.dockerignore`; scan history/artifacts; rotate keys if the workspace was ever shared | 2.5d |
| S6 | S2 | `TRUST_PROXY` is automatic on Vercel and easy to misconfigure behind a self-hosted proxy | `lib/env.ts`, `lib/auth.ts` | Default false; document exact proxy setting; warn when production has no trusted proxy; test spoofed headers | 2.5b |
| S7 | S2 | Operator env provider keys are shared by every organization | `lib/providers/env-keys.ts` | Document as single-tenant feature; in multi mode require stored per-org credentials or explicit opt-in | 2.5b |
| S8 | S2 | No retention policy for audit logs, request metadata, IPs and user agents | `lib/audit.ts`, `lib/db/schema.ts`, `lib/log.ts` | Add documented retention defaults; optional cleanup command; redact metadata keys; size limits | 2.5c |
| S9 | S2 | `metadata` and `tags` are arbitrary JSON on events | `lib/ingest.ts` | Cap size/depth, reject reserved keys, document PII prohibition; keep prompt text out of storage | 2.5c |
| S10 | S2 | One-time setup token could leak through logs or be replayed | new setup code | Hash at rest, constant-time compare, expire/invalidate, never log value, rate limit, only when zero users | 2.5a |
| S11 | S2 | No CSRF/origin review for the new setup form and existing server actions | Next.js server actions; new setup route | Same-site cookie, Next action origin checks, explicit method checks, audit; test cross-origin POST | 2.5c |
| S12 | S2 | Docker image could run as root or contain secrets if built naively | no Dockerfile yet | Multi-stage build, non-root UID, no env files in image, `.dockerignore`, read-only root where possible, no DB port published | 2.5e |
| S13 | S3 | Session cookie is not `__Host-` prefixed; 30-day sessions; no "revoke all" UI | `lib/auth.ts` | Consider `__Host-tb_session` in production, shorter lifetime, session list/revoke later | 2.5c |
| S14 | S3 | API keys are stored as unsalted SHA-256 | `lib/crypto.ts` | Acceptable for high-entropy random keys; keep plaintext shown once; document why | 2.5d |
| S15 | S3 | No PostgreSQL RLS; isolation depends on application queries | schema/queries | Keep app-level isolation and tests; document that direct DB access is trusted; RLS is future hardening | 2.5b |
| S16 | S3 | CSP allows `unsafe-inline` scripts/styles | `next.config.ts` | Framework constraint; document; consider nonce-based CSP later | 2.5d |
| S17 | S3 | No HSTS header | `next.config.ts` | Add only when TLS is terminated; document | 2.5e |
| S18 | S3 | No `npm audit` or license gate in CI | no CI | Add CI jobs and `THIRD_PARTY_NOTICES.md` generation | 2.5d |
| S19 | S3 | Login page claims "No provider traffic leaves through TokenBurn" | `app/login/page.tsx` | Correct the claim: the gateway forwards prompts to the selected provider; ingestion-only mode does not | 2.5a |
| S20 | S3 | "SOC-minded" copy can be read as a certification claim | `app/signup/page.tsx` | Replace with factual security properties; no SOC 2 claim without an audit | 2.5a |

### 6.1 Publication checklist

- [ ] `git status` is clean and the release is built from a tagged commit.
- [ ] No `.env`, `.env.local`, `.data`, backup dump, or key material in the tree or image.
- [ ] Secret scan over the full git history and build context (gitleaks/trufflehog).
- [ ] Rotate any credential that ever existed in a shared workspace or archive.
- [ ] `npm audit --omit=dev` reviewed; no unresolved critical/high vulnerability.
- [ ] License checker and `THIRD_PARTY_NOTICES.md` generated.
- [ ] `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` present.
- [ ] Production setup refuses demo/mock defaults unless explicitly enabled.
- [ ] Setup route unavailable after the first user; token invalidated.
- [ ] Signup disabled by default; single-org mode verified.
- [ ] Tenant isolation tests pass in PostgreSQL, not only PGlite.
- [ ] Backup contains no plaintext credentials; `ENCRYPTION_KEY` is backed up separately.
- [ ] Docker image runs as non-root and has no secrets in layers.
- [ ] README claims match observed behavior (especially provider traffic and price verification).

---

## 7. Licensing assessment

Current state: **no license**. Without a license, the repository is all rights reserved
and cannot be safely used, modified or redistributed by the community. `private: true`
in `package.json` is unrelated to repository licensing and can stay to prevent accidental
npm publication.

### 7.1 Recommended split

> This section records the original licensing assessment and its recommendations. The boundary that
> was actually adopted is documented in [`NOTICE`](../NOTICE) and [`docs/licensing.md`](./licensing.md):
> AGPL-3.0-only for the application and documentation prose, Apache-2.0 for `examples/` and
> `docs/openapi.yaml` only. The CC-BY-4.0 suggestion below was not adopted.

| Component | Recommended license | Why |
| --- | --- | --- |
| Server/core (`app/`, `lib/`, `drizzle/`, `scripts/`) | **AGPL-3.0-only** | Keeps hosted derivatives open; aligns with a future managed-hosting business |
| SDKs, examples, OpenAPI schema | **Apache-2.0** | Maximum adoption; explicit patent grant; easy for companies to embed |
| Documentation | **CC-BY-4.0** or Apache-2.0 | Reusable docs with attribution |
| Brand/name/logo | Trademark policy, not the code license | Prevents confusing forks; does not restrict code rights |

Alternative: **Apache-2.0 for everything**. This maximizes adoption and contributor
comfort but allows a competitor to host a closed derivative. Choose based on whether
hosted-copy protection or adoption is the primary goal.

If AGPL + a proprietary commercial edition is selected, use a Contributor License
Agreement or a broad copyright assignment so the project can dual-license contributions.
If Apache-2.0 is selected, a DCO sign-off is sufficient.

### 7.2 Obligations and notices

- Include the full license text in `LICENSE`.
- Include copyright and license notices for direct and transitive dependencies in
  `THIRD_PARTY_NOTICES.md` (generated, reviewed in CI).
- Keep the OFL font license files for `geist` and `@fontsource/jetbrains-mono`.
- For LGPL `sharp`/`libvips`, include the LGPL notice and do not prevent replacement of
  the library. A container distribution should include the license text and source offer
  information for the LGPL components.
- Do not remove license headers from dependencies.
- Publish a trademark policy separate from the code license.
- This section is not legal advice; obtain counsel review before publication.

### 7.3 Contribution policy

- `CONTRIBUTING.md`: development setup, test commands, coding standards, commit style.
- DCO 1.1 sign-off for every commit.
- `SECURITY.md`: private disclosure address, supported versions, response expectations.
- `CODE_OF_CONDUCT.md`: Contributor Covenant or equivalent.
- Issue/PR templates that ask for reproduction, version, deployment mode and redacted logs.
- CI must run typecheck, lint, tests, build and a PostgreSQL integration job.

---

## 8. Self-hosting plan

### 8.1 Topology

```
Internet / LAN
      |
  reverse proxy (optional, TLS)
      |
  tokenburn app (Next.js standalone, non-root)
      |
  postgres (persistent volume, not published to the host by default)
```

No Redis, no queue, no object store. One app instance by default.

### 8.2 Docker Compose requirements

- `tokenburn` service built from `deploy/Dockerfile`.
- `postgres` service with a named volume `tokenburn_pgdata`.
- `depends_on` with `condition: service_healthy`.
- Postgres health check: `pg_isready`.
- App health check: `GET /api/v1/health` returns 200 (or 503 while degraded).
- App restart policy `unless-stopped`.
- `env_file: .env.community` (not committed).
- Optional reverse proxy profile for Caddy/Traefik; not required.
- No published Postgres port in the default file.
- App port published to `127.0.0.1:3000` by default for local use; the operator can
  expose it behind TLS.

### 8.3 Database lifecycle

- Migrations are forward-only Drizzle SQL files in `drizzle/`.
- Default: `RUN_MIGRATIONS_ON_BOOT=true` for a single-instance community install.
- Release/upgrade path: run `npm run db:migrate` (or `node scripts/migrate.mjs`) as a
  one-shot job, then start the app with `RUN_MIGRATIONS_ON_BOOT=false`.
- Boot migration is safe for one instance; do not run multiple app replicas without a
  migration job and a shared rate limiter.
- Target PostgreSQL 16+ (verify 17/18 in CI); UTF8 encoding required.

### 8.4 First run

1. Generate `.env.community` from the example; generate `AUTH_SECRET`,
   `ENCRYPTION_KEY` and `POSTGRES_PASSWORD`.
2. `docker compose up -d`.
3. Read the one-time setup token from the app logs or the mounted token file.
4. Open `http://localhost:3000/setup`, create the owner and organization.
5. Create the first project and key in the wizard.
6. Send the provided mock event or OpenAI SDK request.
7. Confirm the event is labelled synthetic and priced.

### 8.5 Backup and restore

Backup:

```bash
docker compose exec -T db pg_dump -U tokenburn -Fc tokenburn > tokenburn-$(date +%F).dump
```

Restore:

```bash
docker compose stop tokenburn
docker compose exec -T db pg_restore -U tokenburn --clean --if-exists -d tokenburn < tokenburn-YYYY-MM-DD.dump
docker compose start tokenburn
```

Operational requirements:

- Back up `ENCRYPTION_KEY` and `AUTH_SECRET` separately from the database. Losing
  `ENCRYPTION_KEY` makes stored provider credentials undecryptable; losing `AUTH_SECRET`
  invalidates sessions but does not destroy usage data.
- Encrypt backups at rest and restrict access; a dump contains password hashes, API key
  hashes, encrypted provider credentials and audit metadata.
- Test restore into a fresh volume, verify row counts, login, health, and a priced event.
- Document retention and off-host copy; a backup on the same disk is not a backup.

### 8.6 No-Redis reduced functionality

Without Redis:

- Rate limits are per process. With one app instance this is the intended behavior.
- Provider circuit breakers are per process.
- The in-process cache is per process.
- Multiple app replicas are **not supported** because each process has its own limits
  and the app has no shared cache. Health reports `single_instance_memory`.
- If multi-instance support is required, configure Upstash (the only supported shared
  backend today) or add a generic Redis adapter in a later release. Do not claim
  multi-instance support without testing it.

### 8.7 Hardening

- Run the app as a non-root UID.
- Do not commit `.env` files; use Docker secrets or a root-owned env file with 0600.
- Terminate TLS at a reverse proxy; set `TRUST_PROXY=true` only when the proxy overwrites
  forwarded headers.
- Bind Postgres to the internal Compose network; no host port in the default file.
- Disable signup, demo mode and mock provider in production unless explicitly needed.
- Set `AUTH_SECRET` >= 32 chars and a valid base64 32-byte `ENCRYPTION_KEY`.
- Add HSTS only when HTTPS is guaranteed.
- Restrict egress if the deployment should not call providers.
- Monitor `/api/v1/health`, container restarts, disk usage and backup age.

---

## 9. Developer onboarding plan

### 9.1 Easiest first successful usage event

Target: **under five minutes from `git clone` to a priced, attributed event on the
dashboard**, with no provider account and no cloud account.

Recommended flow:

1. `docker compose up -d` (app + Postgres).
2. Open `/setup`, create the owner and organization.
3. The setup wizard creates `First Project` and a `production` key, showing the key once.
4. Click **Send a test event** (or copy the curl command). The event uses:
   - `provider: "mock"`
   - `usageSource: "synthetic"`
   - a known model and token count
5. The dashboard shows the event, its cost from mock pricing, its project/feature
   attribution and a clear **Synthetic** badge.
6. The next step links to the OpenAI SDK example and to real provider configuration.

This path avoids a real provider key, avoids fake OpenAI data, and exercises ingestion,
pricing, attribution, analytics and budgets end to end.

### 9.2 OpenAI-compatible integration

Existing OpenAI SDKs can point at TokenBurn:

```ts
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.TOKENBURN_API_KEY, // tb_live_...
  baseURL: "http://localhost:3000/api/v1",
});

const response = await client.chat.completions.create({
  model: "mock/echo-small", // or openai/gpt-4.1-mini with a stored provider key
  messages: [{ role: "user", content: "Say hello in one sentence." }],
});
```

Document:

- TokenBurn expects the project key as the bearer token.
- The gateway forwards to the provider only when that provider has a stored or environment
  credential and the model is priced and permitted.
- `model: "recommend"` returns a routing decision without a provider call.
- Streaming is supported; usage is finalized after the stream.
- Mock responses are marked synthetic and are not real provider usage.
- Browser-side SDK calls require CORS, which is intentionally not enabled in 2.5; use a
  server-side SDK or the ingestion API.

### 9.3 SDK requirements

No new SDK is required for the first release:

- The OpenAI SDK is the de facto client for the gateway.
- Ingestion is a single JSON `POST` with a bearer key; a fetch example is enough.
- A future `@tokenburn/sdk` can wrap ingestion, usage queries and gateway helpers. It
  should be Apache-2.0 and published separately from the AGPL core.

Do not block 2.5 on an SDK. Do provide typed examples and an OpenAPI schema so an SDK can
be generated later.

### 9.4 Examples and samples

- `examples/ingest-fetch`: dependency-free Node script that sends one synthetic mock event
  and prints the cost breakdown.
- `examples/openai-node`: OpenAI SDK chat completion through the gateway using the mock
  provider, then the same code with a real provider.
- `deploy/.env.community.example`: safe sample with blank secrets and comments.
- `docs/api.md` + `openapi.yaml`: auth, endpoints, schemas, error codes, rate limits,
  provenance fields, pagination and examples.
- `docs/troubleshooting.md`: setup token, database connection, migrations, 401, 403,
  `pricing_missing`, `environment_forbidden`, rate limits, proxy headers, Docker volume
  permissions, provider verification failures, mock-mode confusion.

### 9.5 API documentation scope

Document at minimum:

- `POST /api/v1/events` (single and batch), idempotency, dedupe, validation, pricing errors
- `GET /api/v1/events`
- `GET /api/v1/usage` (range, groupBy, filters)
- `GET /api/v1/models` (verified vs estimate, mock exclusion)
- `POST /api/v1/route` (preflight, no provider call)
- `POST /api/v1/chat/completions` (OpenAI-compatible, streaming, recommendations)
- `GET /api/v1/health` (readiness, database, rate-limit backend, pricing counts)
- `GET /api/export/usage` (session-authenticated CSV)
- Error envelope, status codes, rate-limit headers, provenance semantics
- Synthetic/mock labeling contract

---

## 10. Free versus future paid boundaries

| Capability | Community (free, self-hosted) | Future commercial |
| --- | --- | --- |
| Usage ingestion | Yes | Managed ingestion at scale |
| Provider adapters | Yes | Additional enterprise adapters |
| OpenAI-compatible gateway | Yes | Managed gateway, global routing, SLA |
| Pricing engine | Yes | Managed price feeds, invoice reconciliation |
| Analytics | Yes | Org-wide multi-team reporting, warehouse export |
| Project attribution | Yes | Chargeback/showback, finance integrations |
| Budgets | Yes, basic | Advanced forecasting, approvals, policy-as-code |
| Governance | Basic RBAC, allow/block lists, hard limits, audit | SSO/SAML/SCIM, advanced RBAC/ABAC, legal hold, WORM audit |
| Alerts | In-app + webhook | PagerDuty/Slack/Teams integrations, on-call workflows |
| Optimization insights | Rules-based, local | ML anomaly detection, custom evaluations, benchmark pools |
| Collaboration | Single workspace/team | Multi-org, comments, shared reports, cross-team workflows |
| Mock provider | Yes, labelled | Test sandbox with hosted fixtures |
| Deployment | Self-hosted Docker Compose | Managed hosting, upgrades, backups, support |
| Support | Community | Commercial support, onboarding, security reviews |
| Billing | None | Not implemented in 2.5 |

Rules for the boundary:

- Never remove a community capability to create a paid tier.
- Do not add fake "enterprise" buttons or paywalls in the community UI.
- Keep commercial code in a separate package/directory with a separate license; do not
  ship it in the community image.
- Keep the database schema compatible; commercial features should be additive.
- Do not implement billing or entitlement checks in 2.5.

---

## 11. Risks and remaining limitations

### Product and adoption

- The current landing page is a hosted-demo showcase, not a self-hosting pitch. It must be
  rewritten or the first impression will be wrong.
- Public signup and a demo workspace are convenient for evaluation but unsafe defaults
  for self-hosting. The first-run flow must be excellent, or users will fall back to demo
  credentials.
- A mock provider is only useful if it is obviously fake. Weak labelling would create
  exactly the "mock usage looks real" failure the project must avoid.
- The product is broad (gateway, analytics, governance, evaluations). The community
  onboarding should not require understanding all of it.

### Technical

- Next.js standalone output plus Drizzle migrations requires careful file tracing; test
  the actual container, not only `npm start`.
- PGlite remains a development dependency and must never be used in the production
  container.
- `TRUST_PROXY` is a common self-hosting failure: wrong setting either weakens rate-limit
  identity or causes all clients to share one bucket.
- No Redis means single-instance only. This is acceptable, but it must be explicit in the
  README, health output and troubleshooting guide.
- The existing `usageSource` type in gateway recording is narrower than the ingestion
  model; mock support needs a careful type change and test.
- The data-mode badge is organization-level, not range-level; mixed synthetic/live data
  can be misread until the UI is corrected.
- Forward-only migrations mean rollback requires a database restore. Document this.

### Security and legal

- The local `.env.local` contains real-looking provider keys. They are untracked, but
  they must not enter an archive, Docker context or release. Rotate if the workspace was
  ever shared.
- The fixed demo API key is not a provider secret, but it is a real bearer token for a
  seeded database and will be flagged by scanners. Remove it.
- AGPL vs Apache is a business decision with real consequences; do not publish before
  counsel review.
- LGPL `sharp` and OFL fonts require notices. A generated notices file is necessary.
- Audit logs and backups contain personal data (emails, IPs, user agents). Add retention
  and access guidance.
- No email verification, password reset or MFA in the community edition. Document as a
  limitation; do not imply enterprise identity support.
- The login page's "No provider traffic leaves through TokenBurn" claim is inaccurate for
  gateway use and must be corrected before publication.

### Not verified in this assessment

- Docker image build and startup
- Compose health checks and persistence
- Backup/restore against the Compose database
- First-run setup flow
- Mock provider end to end
- Multi-instance behavior (explicitly unsupported without Redis)
- Managed PostgreSQL backup/PITR
- Real invoice reconciliation
- Live provider completions (existing suite skips without opt-in keys)
- License counsel review

---

## 12. Phased implementation plan

Each phase should end with a running app and a green verification set. Do not combine
phases into one large refactor.

### Phase 2.5a - Community shell and safe defaults

Scope:

- Add community config (`tenancy`, signup, edition, base URL).
- Add `/setup` and the first-run admin flow.
- Disable public signup by default; gate it explicitly.
- Hide org switching and replace `plan` with edition in single mode.
- Rewrite login/signup/landing copy; correct provider-traffic and SOC claims.
- Keep the existing schema and all current pages.

Exit criteria:

- Fresh database redirects to `/setup`; setup creates one owner and one project.
- Setup is unavailable after the first user; token is one-time.
- `/signup` is blocked unless explicitly enabled.
- All existing tests pass; new setup/gating tests pass.

### Phase 2.5b - Local-first developer experience

Scope:

- Add the mock provider with deterministic models and synthetic provenance.
- Add mock pricing rows, clearly separated from verified pricing.
- Add first-event onboarding path and examples.
- Add API docs/OpenAPI and troubleshooting.
- Add a range-level synthetic indicator.

Exit criteria:

- With no provider keys, a user can create a key and see a priced mock event.
- Mock events are visibly synthetic in API, dashboard, analytics and CSV.
- No mock row is counted as verified/provider-reported.
- OpenAI SDK example works against the mock gateway.

### Phase 2.5c - Security and open-source readiness

Scope:

- Remove fixed demo credentials and the static demo key.
- Rewrite `.env.example`; add `.dockerignore`.
- Add license, contribution, security and code-of-conduct files.
- Add secret-scan and production configuration checks.
- Add audit/metadata retention guidance and limits.
- Review auth, API key storage, tenant isolation, logging and setup CSRF.

Exit criteria:

- `npm run check:prod` fails on demo defaults, weak secrets, missing DB URL and unsafe
  signup settings.
- Secret scan across the working tree and history is clean (or documented exceptions).
- Tenant isolation tests pass on PostgreSQL.
- License/notices review complete.

### Phase 2.5d - Self-hosted deployment

Scope:

- Add `output: "standalone"`, Dockerfile, Compose, entrypoint, migration command.
- Add health checks, persistent volume, non-root runtime.
- Add backup/restore and self-hosting docs.
- Keep Redis optional and document single-instance behavior.

Exit criteria:

- `docker compose up -d` starts app and Postgres from an empty volume.
- `/api/v1/health` is healthy; setup works; a mock event is recorded.
- Restart preserves data.
- `pg_dump`/`pg_restore` round trip matches counts and costs.
- A fresh install with a new volume works again.

### Phase 2.5e - Verification and release candidate

Run and record:

1. `npm run typecheck`
2. `npm run lint`
3. `npm test`
4. `npm run build`
5. `docker compose build`
6. `docker compose up -d` and health check
7. Fresh installation test (empty volume)
8. First-run setup and first synthetic event
9. Database persistence across restart
10. Backup and restore test
11. PostgreSQL integration suite (not only PGlite)
12. Mock provider tests
13. `npm audit --omit=dev`
14. License checker and notices
15. Secret scan over tree and history
16. Production config negative tests (demo, weak secrets, missing DB, unsafe signup)
17. Optional: reverse-proxy `TRUST_PROXY` test

Exit criteria:

- All checks pass or are explicitly documented as environment-limited.
- The release is built from a clean tagged commit.
- Security and licensing review is signed off.
- No known blocker remains before publishing the repository.

### Phase 2.5f - Publication gate

- Publish the repository only after 2.5e sign-off.
- Do not publish a container image built from a dirty tree.
- Publish release notes that state what is verified and what is not.
- Keep the commercial edition boundary out of the community runtime.

---

## 13. Review decisions (approved 2026-12-01)

1. **License:** AGPL-3.0-only for the core, Apache-2.0 for SDKs, examples and the OpenAPI
   schema. Contribute under a CLA/DCO so the project can dual-license if needed.
2. **Tenancy default:** single-org community mode. Public signup is off unless an operator
   sets `TOKENBURN_TENANCY=multi` **and** `TOKENBURN_ALLOW_SIGNUP=true`.
3. **Setup token:** generated at first boot, written to a 0600 file and logged once; only a
   SHA-256 hash is stored. Operator-supplied `TOKENBURN_SETUP_TOKEN` wins. Stale or missing
   tokens rotate while setup is pending; the token is invalidated after setup.
4. **Mock provider:** an integrated, clearly labelled provider in the same process, enabled
   only with `TOKENBURN_MOCK_PROVIDER=true`. No separate simulator service.
5. **SDK:** defer to a later release. The OpenAI SDK plus a published OpenAPI schema is the
   2.5 integration path.
6. **Retention:** add documented defaults, redaction and size limits in 2.5c.
7. **Demo data:** keep the synthetic seed as an explicit development fixture; never run it
   on boot and never expose fixed credentials.
8. **Git history:** do not rewrite history. Remove fixed values from the working tree,
   README and images, and document that they were never real provider secrets.
9. **Branding:** keep the TokenBurn name and visual identity.
10. **Support matrix:** Docker Compose + PostgreSQL 16+ + Node 22/24 is the supported
    community deployment; everything else is best-effort.

### 13.1 Phase 2.5a status (implemented 2026-12-01)

Community shell and safe defaults are in place:

- `lib/community/config.ts`: edition, tenancy, signup, setup-token and mock switches with
  production validation.
- `lib/setup.ts`, `app/setup/page.tsx`, `lib/actions/setup.ts` and
  `components/setup-form.tsx`: token-gated first-run administrator provisioning.
- `lib/onboarding.ts`: `requireNoUsers` transaction guard, `community` plan, timezone and
  token-hash cleanup.
- `instrumentation.ts`: setup token is generated or surfaced before the first request.
- Signup is disabled by default and gated in both the page and the server action; the org
  switcher is hidden in single-tenancy mode; Settings and the shell display the Community
  edition instead of a billing plan.
- Login, signup and landing copy no longer claims that no provider traffic leaves the
  process, no longer advertises "SOC" or "multi-tenant" as a default, and no longer prints
  demo credentials on the landing page.

Verification for this phase:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm test` | 162 tests, 157 passed, 5 opt-in skips, 0 failed |
| `npm run build` | Pass; `/setup` present; `/` is dynamic |
| Fresh-database runtime smoke | `/`, `/login`, `/signup` redirect to `/setup`; health 200 |
| Browser first-run smoke | Setup created one owner, membership, First Project and budget; landed on `/dashboard` |
| Post-setup runtime smoke | `/setup` redirects to `/login?setup=complete`; `/signup` renders the disabled state; Settings and the footer show Community |
| Multi-tenant signup smoke | With `TOKENBURN_TENANCY=multi` and `TOKENBURN_ALLOW_SIGNUP=true`, `/signup` renders the form |

### 13.2 Phase 2.5b status (implemented 2026-12-01)

Local-first developer experience and the labelled mock provider are in place:

- `lib/providers/mock.ts`: in-process adapter with deterministic `mock/echo-small` and
  `mock/echo-large` models, synthetic provenance and clearly separated fixture pricing
  (`source: mock-fixture`, never verified).
- `lib/gateway/transport.ts`: non-streaming and SSE mock completions short-circuit before any
  network call; disabled requests fail with `mock_disabled`. Responses set
  `x-tokenburn-synthetic: true` and a `tokenburn.mock` note.
- `lib/gateway/{context,selection,record,orchestrate}.ts`: the mock provider becomes routable
  without a credential only when enabled and only for explicit `mock/<model>` requests.
  Automatic and recommendation routing never select mock models. Usage is persisted as
  `usage_source = synthetic` and `is_synthetic = true`; realized savings stay null.
- `lib/ingest.ts`: accepts mock events only when enabled and forces synthetic provenance,
  regardless of the submitted `usageSource`.
- `lib/pricing-db.ts`: mock pricing and catalog rows are hidden unless enabled; mock rows never
  count as verified. `GET /api/v1/models` exposes `synthetic` and forces `pricingVerified:
  false` for mock rows.
- UI: Settings → Providers shows the mock state and exact env switch; pricing rows are labelled
  "Synthetic fixture" and cannot be retired; the dashboard explains that mock completions are
  synthetic. Analytics shows a range-level synthetic banner with count, share and cost, and the
  usage API returns `syntheticRequests`. CSV exports already carry `is_synthetic`.
- First-event onboarding: an empty dashboard renders a three-step guide (`/projects`, API
  explorer, mock provider) with a copyable ingestion example. No data is seeded implicitly.
- Docs: `docs/api.md`, `docs/openapi.yaml` and `docs/troubleshooting.md`, plus the new
  community/mock variables in `.env.example`.

Verification for this phase:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm test` | 172 tests, 167 passed, 5 opt-in skips, 0 failed |
| `tests/mock-provider.test.ts` | 10 tests: adapter, opt-in pricing, determinism, SSE, gateway provenance, ingestion guard |
| `npm run build` | Pass |

Remaining phases 2.5d-2.5f are unchanged in section 12 and are not implemented yet.

### 13.3 Phase 2.5c status (implemented 2026-12-02)

Security and open-source readiness work is in place:

- **No built-in demo credentials.** `lib/demo.ts` has no default email, password or API key.
  `npm run db:seed` generates a random password and `tb_live_` key, prints them once and writes
  `.data/demo-credentials.json` (0600, gitignored). `lib/db/seed.ts` refuses to run without the
  generated values and refuses production entirely. All seeded provider credentials are
  explicit `placeholder-*` strings. `scripts/pg-verify.ts` issues a throwaway API key directly
  against the copied database instead of using a committed key.
- **`.env.example` rewritten.** Demo variables are commented out and explain generation; the
  tenancy, signup, setup-token, mock-provider, base-URL and proxy switches are documented.
- **Production gate.** `npm run check:prod` validates production secrets, `DATABASE_URL`, the
  PGlite fallback, demo variables, tenancy/signup consistency, the setup token, flag syntax and
  the working-tree secret scan. It fails on unsafe signup (`TOKENBURN_ALLOW_SIGNUP=true`
  without `TOKENBURN_TENANCY=multi`) and warns on a localhost database, enabled mock provider,
  public signup and per-process rate limits.
- **Secret scan.** `npm run secret:scan` walks tracked files and `-- --history` walks commit
  patches. Both are clean. Known pre-2.5 demo/test placeholders are documented as inert; git
  history was not rewritten.
- **Session hardening.** Production uses the `__Host-tb_session` cookie (Secure, Path=/,
  no Domain); development keeps `tb_session`. Both are read on upgrade, and only the hash is
  stored.
- **Metadata limits.** Ingestion caps `tags` (32 pairs, key ≤64, value ≤256 chars) and
  `metadata` (64 keys, 8 KB JSON, 4 levels deep), rejects the reserved `promptChars` key and
  never persists raw prompt text. Retention guidance for events, gateway requests, audit logs,
  sessions, application logs and backups is in `docs/security-review.md`.
- **License and policy files.** `LICENSE` (AGPL-3.0-only), `NOTICE`, `CONTRIBUTING.md` (DCO
  sign-off and relicense grant), `SECURITY.md` (private disclosure and scope), and
  `CODE_OF_CONDUCT.md`. `docs/licensing.md` records the dependency audit (470 packages, no
  GPL/AGPL/SSPL/BUSL dependency; one LGPL image-optimisation binary noted).
- **Security review.** `docs/security-review.md` records the auth, key lifecycle, tenant
  isolation, credential, logging, CSRF and secret-handling review plus remaining operator
  responsibilities.

Verification for this phase:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm test` | 178 tests, 173 passed, 5 opt-in skips, 0 failed |
| `tests/release-checks.test.ts` | Secret scan flags live-shaped keys, allows placeholders and scans the repo clean; production gate rejects unsafe signup |
| `npm run secret:scan` | Clean |
| `npm run secret:scan -- --history` | Clean (documented historical placeholders) |
| `npm run check:prod` (missing DB) | Fails with `DATABASE_URL` error |
| `npm run check:prod` (valid config) | Passes with only operational warnings |
| `npm run build` | Pass |

Docker/Compose, PostgreSQL end-to-end verification, fresh-install and backup/restore checks
remain in 2.5d-2.5f.

### 13.4 Phase 2.5d status (implemented 2026-12-02)

Self-hosted deployment artifacts are in place:

- `next.config.ts` sets `output: "standalone"`.
- `Dockerfile`: multi-stage `deps` → `builder` → `runner` on `node:22-bookworm-slim`, non-root
  UID/GID 1001, standalone server, copied `drizzle/` and the migration script, no build secrets,
  `HEALTHCHECK` against `/api/v1/health`, and `.data` pre-created with the right ownership. Local
  runtime state is removed from the build output.
- `docker/entrypoint.sh` applies migrations with `scripts/migrate.mjs` before starting the server
  and disables the duplicate boot migration.
- `scripts/migrate.mjs`: plain ESM migration runner with bounded retries, usable as
  `docker compose run --rm app node scripts/migrate.mjs`.
- `compose.yaml`: single app instance + PostgreSQL 16, database health check, private database
  port (not published), named volumes for the database and setup token, app health check,
  graceful stop, and optional Upstash variables. Redis remains optional and single-instance
  behaviour is documented.
- `.env.docker.example`: required `POSTGRES_PASSWORD`, `AUTH_SECRET`, `ENCRYPTION_KEY`, plus
  tenancy, signup, setup-token, mock, proxy and port switches.
- `.dockerignore` excludes `.env*`, `.data`, `node_modules`, `.next`, VCS and logs; `.gitignore`
  now tracks `.env.docker.example` without tracking real env files.
- Docs: `docs/deployment.md` (TLS, proxy, health, upgrades, PGlite-to-PostgreSQL migration,
  non-container install, hardening) and `docs/backup-restore.md` (logical and volume backups,
  restore, verification SQL, retention).
  `docs/troubleshooting.md` gained Docker-specific failures.

Verification for this phase:

| Check | Result |
| --- | --- |
| `docker compose config --quiet` | Pass |
| `docker compose build` | Pass on 2026-12-03 (Docker Engine 29.10.1, Compose v5.8.1); 460 MB image, runtime user `nextjs` (uid 1001), no `.env` or PGlite data inside the image. |
| `scripts/migrate.mjs` | Applied all migrations to a fresh PostgreSQL 18 cluster |
| `node .next/standalone/server.js` (production env) | Health `ok`, database `postgres`, version 2.5.0 |
| `/setup` on a fresh database | `200` with the setup form |
| First synthetic event | `201`, `provider: mock`, `usageSource` synthetic, priced at `0.000024` |
| `GET /api/v1/usage` | `requests: 1`, `syntheticRequests: 1` |
| Restart | Same usage after restart (persistence) |
| `npx tsx scripts/pg-verify.ts` | Full PostgreSQL suite, production build, ingest/dedupe/recommendation/export checks, and a cold-copy backup/restore with matching counts and `902.230609` total cost |
| `npm run check:prod` | Pass on valid config; fails on missing DB (re-verified) |

Compose startup, a true fresh volume, first-run setup, persistence and `pg_dump`/`pg_restore`
were completed on 2026-12-03 on a virtualization-capable host; section 13.5 records the results.
The verification also caught a stale hard-coded fallback in the health route: the standalone server
reported version `2.4.0` because `npm_package_version` is unset outside npm. The route now reads
the version from `package.json`, and the running container reports `2.5.0`.

### 13.5 Phase 2.5e status (complete, 2026-12-03)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm test` | 178 tests, 173 passed, 5 opt-in skips, 0 failed |
| `npm test` against PostgreSQL (inside `pg-verify`) | Pass |
| `npm run build` | Pass; standalone server present |
| `npm run secret:scan` / `--history` | Clean |
| `npm run check:prod` negative tests | Fail on missing DB, demo variables, weak secrets and unsafe signup |
| `npm audit --omit=dev` | 0 vulnerabilities; `postcss` pinned via override. 4 moderate dev-only esbuild advisories via drizzle-kit tooling, documented in `docs/licensing.md`. |
| License inventory | Complete; see `docs/licensing.md` |
| `docker compose build` / `up -d` | Pass; `db` and `app` healthy; entrypoint applied migrations before serving |
| Fresh volume | `down -v` then `up -d`: health `ok`, version `2.5.0`, `/setup` returned `200` |
| First-run setup path | Administrator, organization, project, environments and API key created; `/setup` then returned `307` to `/login?setup=complete` |
| First synthetic event | `201`, priced `0.000190`, `usageSource: synthetic`; identical replay returned `duplicate: true` |
| Persistence across restart | `requests: 1`, `syntheticRequests: 1` and cost unchanged after restart |
| `pg_dump`/`pg_restore` into a fresh stack | `pg_restore` exit 0; all row counts, `0.000190` total cost and the original API key matched after restore |
| Runtime hardening | Non-root uid 1001; no `.env` or PGlite data in the image; shipped Compose publishes only app port 3000, not PostgreSQL |
| Browser UI login | `__Host-` secure session over `http://localhost`; dashboard loaded as the provisioned admin with no console errors |

### 13.6 Phase 2.5f publication gate

Docker verification is complete (13.5) and `npm audit --omit=dev` is clean. Publication still
requires a clean commit and tag from this tree, sign-off on `docs/security-review.md` and
`docs/licensing.md`, and release notes that separate verified behavior from environment-specific
notes. Do not publish an image built from a dirty tree.

### 13.7 Phase 2.5.1 adoption release (verified 2026-12-03, unpublished)

2.5.1 is a public-adoption and developer-experience release on top of the 2.5.0 codebase. It adds
no product surface and no schema migration. The v2.5.0 tag and release history are unchanged.

Adoption work completed:

- Five-minute Docker quick start using the synthetic mock provider and
  `npm run init:docker -- --demo`; no provider account is needed for the first successful event.
- Documentation index, PostgreSQL, integration, pricing/provenance, security/retention and FAQ
  guides, plus a verification record.
- Runnable Apache-2.0 example at `examples/usage-report` with default, `--estimated` and
  `--gateway` modes.
- GitHub issue forms, pull request template and a Node 22/24 CI workflow.
- Provenance fields added to `GET /api/v1/events` (`usageSource`, `isSynthetic`) and to the CSV
  export (`usage_source`), matching what the documentation already claimed.

Verification was run on a fresh Docker Compose volume with PostgreSQL 16 and the mock provider. The
full environment, commands, outputs and limitations are in `docs/verification.md`; the summary is:

| Check | Result |
| --- | --- |
| TypeScript / ESLint | Pass |
| `npm test` | 178 tests, 173 passed, 5 opt-in live-provider skips, 0 failed |
| `npm run build` | Pass; standalone output |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Secret scan, tree and history | Clean |
| `npm run check:prod` | Pass; expected single-instance rate-limit warning |
| Docker build and startup | Pass; `app` and `db` healthy, migrations before traffic |
| Fresh first-run setup | Pass; owner, organization, project, environments and budget created |
| API key creation | Pass after fixing a real defect: revalidating the current project route discarded the one-time key panel |
| First synthetic event | `201`, `0.000190`, synthetic provenance |
| Duplicate replay | `200`, `duplicate=true`, no double count |
| Restart and rebuild persistence | Event ids, totals and cost unchanged |
| `pg_dump` / `pg_restore` | Matching row counts and `0.001269` total cost |
| Example default / estimated / gateway | All three modes passed |

Remaining adoption blockers are operational rather than functional: no live-provider walkthrough was
performed, there is no hosted demo, and the supported topology is still one app instance. The
first-ten-user plan and privacy-respecting measurement proposal are in `docs/adoption.md`.

**Publication state:** the 2.5.1 changes were verified from a dirty working tree on top of
`41b3924`. They must be committed, tagged and published as a separate release before the version is
announced. Do not publish an image built from an uncommitted tree.
