# Licensing

## Project license

TokenBurn is licensed under **AGPL-3.0-only** (see [`LICENSE`](../LICENSE)). The AGPL was chosen so
that a modified TokenBurn offered as a network service must also publish its source. There is no
separate commercial license requirement for self-hosting.

- Core application, server, UI and tests: AGPL-3.0-only.
- Documentation prose under `docs/`, including the HTTP API guide [`docs/api.md`](./api.md):
  AGPL-3.0-only.
- Integration examples and their READMEs under [`examples/`](../examples/): Apache-2.0 (see
  [`examples/LICENSE`](../examples/LICENSE)).
- The OpenAPI specification [`docs/openapi.yaml`](./openapi.yaml): Apache-2.0.

Only the Apache-2.0 files listed above are licensed for reuse as SDK material; the rest of `docs/`
is not relicensed.

Contributions require a Developer Certificate of Origin sign-off and a license grant that allows the
project to relicense under a compatible license in the future. See
[`CONTRIBUTING.md`](../CONTRIBUTING.md).

## Dependency audit

Audit performed on 2026-12-01 against the installed dependency tree (470 packages).

| License | Packages | Notes |
| --- | ---: | --- |
| MIT | 390 | Permissive; attribution required. |
| Apache-2.0 | 32 | Permissive; patent grant; NOTICE obligations. |
| ISC | 25 | Permissive. |
| BSD-2-Clause | 7 | Permissive. |
| BSD-3-Clause | 4 | Permissive; no-endorsement clause. |
| Apache-2.0 AND LGPL-3.0-or-later | 1 | `@img/sharp-win32-x64` (optional Next.js image optimisation binary that bundles libvips). |
| MPL-2.0 | 1 | `axe-core` (development/accessibility tooling). File-level copyleft; no source changes. |
| CC-BY-4.0 | 1 | `caniuse-lite` data; attribution required. |
| Python-2.0 | 1 | `argparse` (parser used by tooling). |
| BlueOak-1.0.0 | 1 | Permissive. |
| `(AFL-2.1 OR BSD-3-Clause)` | 1 | Choose BSD-3-Clause. |
| CC0-1.0 | 1 | Public domain dedication. |
| 0BSD | 1 | Permissive. |
| Unlicense | 1 | `postgres` client. |
| OFL-1.1 / SIL OFL | 2 | Geist and JetBrains Mono fonts. |

No GPL/AGPL, SSPL or Business Source License dependency was found outside the project's own
AGPL-3.0 licensing. No dependency was found with an unknown or missing license in the installed
tree.

### LGPL note (libvips / sharp)

Next.js can use `sharp` for image optimization. The Windows binary in this tree declares
`Apache-2.0 AND LGPL-3.0-or-later`. If you distribute a container image that includes that binary:

- keep the LGPL notice and license text in the image or accompanying notices;
- allow replacement of the LGPL-covered library (do not statically link or obstruct replacement);
- publish the corresponding source or a written offer if you modify the LGPL component.

TokenBurn does not modify `sharp` or libvips. The application does not depend on image
optimisation for core behavior; you may remove the optional binary from a minimal deployment if
your distribution policy requires it.

### Fonts and data

Geist and JetBrains Mono are distributed under the SIL Open Font License 1.1. `caniuse-lite`
(browserslist data) is CC-BY-4.0 and requires attribution; it is a build-time dependency.

## Dependency security audit

Audit performed on 2026-12-02 with `npm audit` on the updated lockfile.

- **Production (`npm audit --omit=dev`): 0 vulnerabilities.**
- Development only: 4 moderate advisories in `esbuild <=0.24.2`, reached through
  `@esbuild-kit/core-utils` → `@esbuild-kit/esm-loader` → `drizzle-kit` (migration tooling).
  These are not installed in the production image (`drizzle-kit` is a devDependency and is not
  traced by the standalone build). The suggested fix downgrades `drizzle-kit` to 0.18.1, a
  breaking change; it was not applied. Re-check when drizzle-kit updates its loader.
- A production `postcss` advisory (Next.js bundled `postcss@8.4.31`) was resolved with an npm
  `overrides` entry pinning `postcss` to `8.5.34`. `npm audit --omit=dev` is clean after the
  change; typecheck, lint, tests and build pass.
- `cross-spawn` (dev) was updated with `npm audit fix`.

Advisories are not a licence issue, but they are part of the same release gate. Re-run the audit
before publication and record any new findings here.

## Release checklist

1. Run `npm ci` from a clean checkout and confirm `package-lock.json` is the only lockfile.
2. Re-run the license inventory whenever dependencies change.
3. Run `npm audit --omit=dev` and review production findings.
4. Run `npm run secret:scan` and `npm run secret:scan -- --history`.
5. Include `LICENSE`, `NOTICE`, `SECURITY.md`, `CONTRIBUTING.md` and this file in the release
   artifact.
6. Do not add a dependency with a copyleft license that is incompatible with AGPL-3.0-only
   distribution without a maintainer review.
7. Do not describe the project as certified, audited or enterprise-ready unless that review has
   actually happened.

## Trademarks

The TokenBurn name and logo are project trademarks. The software license does not grant permission
to use them in a way that suggests endorsement of a fork or hosted service. Forks should use a
distinct name and visual identity.

## Historical note

The repository history was not rewritten during the 2.5 community migration. Pre-2.5 commits and
documentation contain demo credentials and placeholder provider keys. They were never real
credentials and cannot authenticate against any provider or TokenBurn deployment. The current
working tree and every release artifact must be clean; see `docs/security-review.md`.
