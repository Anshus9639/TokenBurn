# 2.5.1 verification record

This page records what was executed for the 2.5.1 release candidate, on which environment, and
what the result was. It is deliberately narrower than a general security or compliance claim.

**Verification date:** 2026-12-03
**Source state (original snapshot):** working tree on top of commit `41b3924` (the published 2.5.0
release). The 2.5.1 changes described here were **not committed or tagged** when this record was
originally written; that statement describes the original verification snapshot only. No 2.5.1
image or package was published.

## Environment

| Component | Version / detail |
| --- | --- |
| Host | Windows, Docker Desktop backend |
| Node.js | v24.21.0 |
| npm | 11.19.0 |
| Docker Engine | 29.10.1 |
| Docker Compose | v5.8.1 |
| Application | TokenBurn 2.5.1 |
| Runtime image | `node:22-bookworm-slim`, standalone Next.js 15.5.29 |
| Database | PostgreSQL 16 (`postgres:16-alpine`) |
| Mock provider | enabled for the walkthrough |

The host had no pre-existing `tokenburn` container or named volume when this run started. The first
`docker compose up -d --build` created both volumes, so setup and ingestion below ran against a fresh
database.

## Static and automated checks

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | Pass |
| ESLint | `npm run lint` | Pass |
| Tests | `npm test` | 183 tests, 16 suites: 178 passed, 5 skipped, 0 failed |
| Production build | `npm run build` | Pass; standalone output generated |
| Production dependencies | `npm audit --omit=dev` | 0 vulnerabilities |
| Secret scan (tree) | `npm run secret:scan` | Clean |
| Secret scan (history) | `npm run secret:scan -- --history` | Clean after allowlisting inert test fixtures that predate this release |
| Production configuration | `npm run check:prod` with production secrets | Pass; only the expected single-instance rate-limit warning |

The five skipped tests are the opt-in live-provider smoke tests. They require
`TOKENBURN_LIVE_SMOKE=1` and real provider keys, and were intentionally not run. See
[Not verified](#not-verified).

## Docker and first-run walkthrough

| Step | Result |
| --- | --- |
| `docker compose up -d --build` | Build passed; `db` and `app` reached `healthy` |
| Migration before traffic | Entrypoint logged `migrations applied` before Next.js served requests |
| `GET /api/v1/health` | `status=ok`, `version=2.5.1`, `database=reachable`, `databaseBackend=postgres`, `mockProviderEnabled=true` |
| Fresh database redirect | `/setup` rendered the first-run form |
| Setup token | Generated in the app volume; readable with `docker compose exec app cat /app/.data/setup-token` |
| First-run setup | Created owner, organization, `First Project`, `production` and `development` environments, and the $100 monthly organization budget |
| API key creation | Key created from **Projects → First Project → API keys** |
| One-time key display | The key remained visible with a **Copy key** button after the action completed |
| First synthetic event | HTTP `201`, `costUsd=0.000190`, `pricingVersion=1` |
| Duplicate replay | HTTP `200`, `duplicate=true`, same event id, no additional usage row |
| Provenance in `GET /api/v1/events` | `usageSource=synthetic`, `isSynthetic=true` |
| Usage totals | `totals.requests=2`, `totals.syntheticRequests=2`, `totals.costUsd=0.00038` after two accepted events |
| CSV export | HTTP `200`; header includes `usage_source,is_synthetic`; first row ends `synthetic,true` |
| Restart persistence | After `docker compose restart app`, health returned `ok`; event ids, totals and cost were unchanged |
| Rebuild persistence | After rebuilding the image, setup data and usage were still present |
| `pg_dump` / `pg_restore` | Restore into a fresh database produced `events=4`, `cost=0.001269`, `keys=2`, `projects=1`, matching the source |
| Runtime user | Container runs as non-root UID/GID 1001 |
| Browser login | `http://localhost` session worked; dashboard and analytics loaded with no console errors |

The backup/restore check used `pg_dump -Fc` and `pg_restore` into a newly created database in the
same PostgreSQL instance, then compared row counts and summed cost before dropping the temporary
database. A separate volume-level restore is described in
[backup-restore.md](./backup-restore.md).

## Example integrations

The bundled example was run in all three modes against the Docker stack:

| Mode | Command | Result |
| --- | --- | --- |
| Default synthetic ingest | `npm run example:usage` | HTTP `201`, `cost=$0.000190`, stored `usageSource=synthetic` |
| Estimated usage | `npm run example:usage -- --estimated` | HTTP `201`, `cost=$0.000880`, stored `usageSource=estimated`, `isSynthetic=false`; no provider call |
| Mock gateway | `npm run example:usage -- --gateway` | HTTP `200`; response headers reported `x-tokenburn-usage-source: synthetic`, `x-tokenburn-synthetic: true`, cost `$0.000009` |

The estimated mode uses the bundled `openai/gpt-4.1-mini` fixture pricing; it sends token counts and
lets the server price them. It is not a live OpenAI call.

## Defects found during verification

1. **The one-time API key panel disappeared after creation.** The server action revalidated the
   current `/projects/[id]` route, which replaced the client tree and discarded the key before the
   user could copy it. The action now revalidates `/projects` instead, so the key stays visible until
   the user navigates away. This is an onboarding-blocking bug and is fixed in the 2.5.1 tree.
   **Superseded after merge:** the merged candidate still reset the panel. See
   [Post-merge regression and 2.5.1 P0 remediation](#post-merge-regression-and-251-p0-remediation-2026-12-04).
2. **The health response shape in the docs was wrong.** Documentation said `database: "postgres"`;
   the real response is `database: "reachable"` plus `databaseBackend: "postgres"`. The quick start
   and deployment guide now match the code.
3. **The history secret scan flagged inert test fixtures.** The values were test passwords and fake
   keys committed before this release. Git history was not rewritten; the scanner now records them
   as known historical placeholders alongside the existing allowlist. The working-tree scan remains
   clean without adding broad ignores.

## Release-blocker remediation (2026-12-03)

The review found three blockers and one safety hardening item. All were fixed in the working tree and
re-verified.

| Item | Change | Verification |
| --- | --- | --- |
| B1 Windows line endings | Added `.gitattributes` with `* text=auto`, `*.sh text eol=lf`, `Dockerfile text eol=lf` and `*.dockerfile text eol=lf`. | `git check-attr` reports `text: set`, `eol: lf` for `docker/entrypoint.sh` and `Dockerfile`. A genuine `git -c core.autocrlf=true clone --no-local` of the proposed tree checked out `docker/entrypoint.sh` as 234 bytes with zero CR bytes (`23 21 2F 62 69 6E 2F 73 68 0A`). The image built, the Compose stack started, `app` and `db` reached `healthy`, `/setup` completed, a key was created, and a first event returned `201` with `costUsd=0.000222` and `usageSource=synthetic`. |
| B2 Apache license text | Replaced `examples/LICENSE` with the verbatim Apache-2.0 text and added SPDX headers to the example sources and READMEs. | Byte-for-byte comparison with `https://www.apache.org/licenses/LICENSE-2.0.txt` returned `exactEqual=true` (11,358 bytes); the appendix and `(a)`–`(d)` markers are present. The AGPL-3.0-only core `LICENSE` was not changed. |
| B3 License boundary wording | `NOTICE`, `docs/licensing.md`, `docs/api.md` and `docs/openapi.yaml` now agree: application and `docs/` prose are AGPL-3.0-only; only `examples/` and `docs/openapi.yaml` are Apache-2.0. | `docs/api.md` carries an explicit AGPL note; `docs/openapi.yaml` carries `# SPDX-License-Identifier: Apache-2.0`; `examples/README.md` and the example source carry Apache-2.0 SPDX headers. No blanket relicensing of `docs/`. |
| `init:docker` production safety | The helper now exits non-zero when `NODE_ENV=production`, unless `--allow-production` is passed explicitly. A production demo run also prints a mock-provider warning. | Five new tests in `tests/init-docker-env.test.ts` cover production refusal (demo and non-demo), a normal development demo run, a normal non-demo run, and the explicit override. All pass. Documentation in `README.md`, `docs/quickstart.md`, `docs/deployment.md` and `docs/troubleshooting.md` was updated. |

### 2.5.0 → 2.5.1 upgrade

An isolated Compose project was built from the `v2.5.0` tag, first-run setup was completed, and two
baseline events were ingested. The 2.5.1 app was then attached to the same database volume.

| Measurement | 2.5.0 baseline | After 2.5.1 |
| --- | --- | --- |
| Organizations / users / projects | 1 / 1 / 1 | 1 / 1 / 1 |
| API keys | 1 | 1 |
| Usage events | 2 | 3 (one new event) |
| Total cost | `$0.001950` | `$0.002030` |
| Provenance | 1 synthetic (`$0.000190`), 1 estimated (`$0.001760`) | 2 synthetic (`$0.000270`), 1 estimated (`$0.001760`) |
| Migrations | 5 | 5 (no schema change) |

The pre-upgrade API key still authenticated after the upgrade (HTTP `200`) and successfully ingested
the new event (HTTP `201`, `$0.000080`). Health reported `version=2.5.1` and `database=reachable`.

## Screenshots

The screenshots in `docs/screenshots/2.5.1-*.png` were captured from this Docker run with two
synthetic events and no provider credentials. The API-key screenshot was taken after the one-time
key panel was dismissed, so only masked key prefixes are visible.

## Reproduce

```bash
npm run init:docker -- --demo
docker compose up -d --build
docker compose ps
curl -s http://localhost:3000/api/v1/health
```

Then complete `/setup`, create a key, and run:

```bash
TOKENBURN_URL=http://localhost:3000 TOKENBURN_KEY=tb_live_YOUR_KEY \
  npm run example:usage
```

For the full check set:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run secret:scan -- --history
npm audit --omit=dev
NODE_ENV=production DATABASE_URL=... AUTH_SECRET=... ENCRYPTION_KEY=... npm run check:prod
```

## Not verified

- **Live provider calls.** OpenAI, Anthropic, Gemini, Groq and Mistral adapters are covered by
  fixtures and unit/integration tests, and the mock provider exercised the gateway path. No live
  provider request was made for this record.
- **Invoice-level reconciliation.** Costs are computed from the pricing catalog, not matched to a
  provider invoice.
- **A specific TLS terminator, cloud provider or operating-system matrix.** Only the local Docker
  path above was exercised.
- **Horizontal scaling.** The supported topology is one app instance; rate limits and circuit state
  are per process unless Upstash is configured.
- **Security certification.** No SOC 2, ISO 27001 or similar attestation exists.

## Candidate verification addendum

This addendum records the temporary CI branch and supersedes the original snapshot wording for the
candidate review. The original snapshot was taken before the 2.5.1 changes were committed or tagged.

- **Candidate version:** 2.5.1.
- **Candidate commit SHA after the DCO amend:** `fd101e9b79af9bb005a87b32697ae272df8d20ae`.
- **Parent commit:** `41b3924f53cda7ad3ea803f0567c8143c4198ca6` (`main`, the published 2.5.0 release).
- **Original candidate SHA:** `58ec1efe7afcb921b8c734566c8ddbd9030d8528`.
- **Original hosted GitHub Actions run:**
  <https://github.com/Anshus9639/TokenBurn/actions/runs/47111373688> — `pull_request` event; Node 22
  (`v22.23.5`) and Node 24 (`v24.22.3`) both passed on
  `58ec1efe7afcb921b8c734566c8ddbd9030d8528`.

Amending the commit to add the DCO trailer changed the SHA from `58ec1ef…` to `fd101e9…`. Folding this
addendum into the same commit changes the SHA again. A commit cannot contain its own hash, so the final
branch HEAD is the commit the fresh hosted run must verify; its SHA is shown on
[PR #1](https://github.com/Anshus9639/TokenBurn/pull/1) and in the new run. The original run above does
**not** cover the amended commit, and this addendum does not claim that it does. A fresh
`pull_request` run on the amended SHA is required before the candidate can be described as CI-verified.

### Accepted npm audit exception

- `npm audit` reports four moderate advisories: `GHSA-67mh-4wv8-2f99` (`esbuild <=0.24.2` via
  `@esbuild-kit/core-utils` → `@esbuild-kit/esm-loader` → `drizzle-kit`).
- The finding is pre-existing and dev-only; `drizzle-kit` is unchanged from 2.5.0.
- The exception is accepted for this CI run. No dependency downgrade or unrelated change was made.
- `npm audit --omit=dev` reports **zero production vulnerabilities**.

The candidate remains **unpublished and untagged**: no 2.5.1 tag, GitHub Release, Docker image, npm
package or deployment exists.

## Post-merge regression and 2.5.1 P0 remediation (2026-12-04)

The release-readiness audit on the merged candidate reproduced the one-time key failure through the
real browser UI. The original entry above described an earlier attempted fix that did not hold in the
merged tree.

- **Merge commit:** `2c0c81e3fbf224418d92fffc85b8402cf64bba1d`.
- **Verified PR head before merge:** `b8682940f77410a628b00d04679bc39ba411130c`.
- **Hosted CI before merge:** run `47113303408` passed on Node 22 and Node 24 at `b868294…`.
- **Post-merge push run:** `47116821323` passed on Node 22 and Node 24 at `2c0c81e…`.

**Symptom.** Creating a key persisted the row and the server action response contained
`data.token`, but the client reset `useActionState` before the panel rendered. The submit button
remained on “Creating…” and the plaintext token could not be recovered from the UI.

**Cause.** `createApiKeyAction` called `revalidatePath("/projects")` and
`revalidatePath("/explorer")` in the same action response that carried the one-time token. The
revalidation re-rendered the client tree and discarded the token state. Revalidating the project
index instead of the current route did not prevent the reset.

**Fix.** The action now returns the token without revalidating. The client keeps the token in
component state, locks further creation, and renders **Copy key** and **Done**. **Done** clears the
token and reloads the page, so the key list updates only after the one-time display is finished. The
token is never written to local storage, session storage, cookies, logs or a database column; the
database continues to store only the SHA-256 hash.

- **Fix commit:** `338cc2f59763528e63252816da74793200cad0c2`.
- **Regression coverage:** `tests/api-key-creation.test.ts` covers hashed persistence, one-time token
  return, list projections without the token or hash, cross-organization rejection and
  environment scoping. `tests/api-key-form.test.ts` renders the real client component in jsdom and
  covers display after creation, copy without dismissal, the disabled create control, `Done`
  refreshing the list, storage staying empty, and failed creation not showing a token.
- **Fresh automated gates after the fix:** `npm ci`, typecheck, lint, `npm test` (190 tests: 185
  passed, 5 opt-in live-provider tests skipped, 0 failed), `npm run build`, `npm run secret:scan`,
  `npm audit --omit=dev` (0 vulnerabilities) and `npm run check:prod`.
- **Fresh Docker/browser verification:** an isolated Compose project (`tokenburn-audit`, port 3100,
  PostgreSQL 16) was built from the fix tree; health returned `status=ok`, `version=2.5.1`,
  `database=reachable` and `databaseBackend=postgres`. In the real browser, creating
  `audit-fix-key-6` rendered the one-time panel with a 56-character token, disabled the create
  controls, and left `localStorage`, `sessionStorage` and `document.cookie` free of the token.
  **Copy key** copied the exact value without dismissing the panel; **Done** removed the token and
  reloaded to a list showing 7 issued keys including the new one. A full reload still showed the key
  but no complete token. A key created through the same flow authenticated `POST /api/v1/events`
  (HTTP 201, `costUsd=0.000190`); a duplicate replay returned HTTP 200 with `duplicate=true` and did
  not add usage; a later event after dismissal returned HTTP 201 and totals reached 2 requests /
  `$0.000240`.
- **Hosted CI after the fix:** [run `47187210226`](https://github.com/Anshus9639/TokenBurn/actions/runs/47187210226)
  passed on Node 22 (`v22.23.5`) and Node 24 (`v24.22.3`) at `338cc2f…`.

## Release note

Do not publish an image built from a dirty tree. The 2.5.1 version, changelog and this record must be
committed and tagged together before a release is announced.
