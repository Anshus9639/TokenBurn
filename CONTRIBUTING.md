# Contributing to TokenBurn

Thanks for helping improve TokenBurn. This project is released under AGPL-3.0-only and aims to
stay usable as a self-hosted community product.

## Before you start

- Search existing issues and discussions before opening a new one.
- For security vulnerabilities, follow [`SECURITY.md`](SECURITY.md) instead of opening a public issue.
- For large changes, open an issue describing the problem and proposed design first.
- By participating, you agree to the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## Development setup

Requirements: Node.js 22 or 24 and npm. PostgreSQL is optional for day-to-day work; the embedded
PGlite database is used by tests and local development.

```bash
npm install
cp .env.example .env.local
npm run dev
```

The first request redirects to `/setup`; use the one-time token from the boot log or
`.data/setup-token`. `npm run db:seed` optionally creates a development fixture and prints generated
credentials. Never commit `.env.local` or `.data/`.

## Pull requests

1. Fork the repository and create a focused branch.
2. Keep the change small and scoped to one problem.
3. Add or update tests for behavior changes.
4. Run every check before opening the pull request:

   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   npm run secret:scan
   ```

5. Describe the change, the user impact, and any migration or security consideration.
6. Link the issue the change addresses.

UI changes should preserve the existing design system and explicitly label measured, estimated,
projected and synthetic data. Never present mock or seeded values as provider-reported usage.

## Commit sign-off

This project uses the [Developer Certificate of Origin 1.1](https://developercertificate.org/).
Every commit must be signed off:

```bash
git commit -s -m "gateway: reject unsupported mock pricing"
```

The sign-off certifies that you wrote the contribution or have the right to submit it under the
project's license. Contributions without a sign-off may be asked to amend the commit.

By contributing, you license your contribution under AGPL-3.0-only (or Apache-2.0 for SDK, example
and OpenAPI files) and grant the project permission to relicense it under a compatible license if
the project adopts one in the future. If a signed Contributor License Agreement is required for a
specific contribution, a maintainer will ask before merging.

## Code expectations

- TypeScript strict mode; no `any` unless unavoidable and explained.
- Server-side cost and authorization decisions stay on the server.
- Every database query is scoped by organization.
- Do not log credentials, raw prompts or customer identifiers.
- Do not add a runtime dependency without checking its license and maintenance status.
- New provider adapters must preserve reported usage and never fabricate token counts.

## Reporting bugs

Include the TokenBurn version or commit, deployment mode (PGlite or PostgreSQL), Node version,
relevant configuration with secrets removed, reproduction steps, expected behavior and actual
behavior. Structured logs are JSON; redact anything sensitive before pasting them.
