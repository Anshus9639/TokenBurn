# Security policy

## Supported versions

TokenBurn 2.5.x is the current community release line. Security fixes are applied to the latest
minor release. Older releases are best-effort.

| Version | Supported |
| --- | --- |
| 2.5.x | Yes |
| 2.4.x and earlier | No |

## Reporting a vulnerability

Do **not** open a public issue, discussion or pull request for a suspected vulnerability.

Use GitHub's private vulnerability reporting for this repository:

<https://github.com/Anshus9639/TokenBurn/security/advisories/new>

Include:

- a description of the issue and the affected component;
- reproduction steps or a proof of concept;
- the version or commit you tested;
- the impact you believe it has;
- any suggested fix or mitigation;
- whether you want to be credited.

If private reporting is unavailable, open a minimal public issue asking a maintainer for a private
channel. Do not include vulnerability details in that issue. Never include real customer data,
production credentials or third-party personal information in a report.

## What to expect

- Acknowledgement within 3 business days.
- An initial assessment within 7 business days.
- A coordinated disclosure date once a fix is available, typically within 90 days. We will keep you
  informed of progress and credit you unless you ask otherwise.
- We may publish an advisory after a fix ships.

## Scope

In scope:

- authentication and session handling;
- API key issuance, storage, scoping and revocation;
- organization isolation and RBAC bypasses;
- provider credential encryption and exposure;
- gateway routing, budget and governance bypasses;
- injection, SSRF, path traversal and unsafe deserialization;
- secret leakage in logs, exports, errors or the repository;
- denial of service that is not simply "send a lot of traffic".

Out of scope:

- vulnerabilities that require a compromised host, database or `ENCRYPTION_KEY`;
- missing security headers on local development builds;
- findings from automated scanners without a demonstrated impact;
- social engineering;
- the behaviour of third-party LLM providers;
- cost differences between TokenBurn's catalog and a provider invoice (see
  [`docs/financial-reconciliation.md`](docs/financial-reconciliation.md)).

## Security model and limitations

- The community edition is designed for a **single instance** by default. Rate limits and provider
  circuit breakers are per process unless Upstash Redis is configured; circuit state always stays
  per instance.
- There is no SOC 2, ISO 27001 or similar certification. Do not treat the project as certified.
- Provider keys saved in Settings are encrypted with `ENCRYPTION_KEY`. Rotating that key makes
  existing credentials unreadable; re-save them afterwards.
- The default first-run setup token is printed to the boot log and written to a `0600` file. Treat
  boot logs as sensitive until setup completes.
- Demo seeding is disabled in production. Mock-provider usage is synthetic, labelled and excluded
  from verified savings.
- Backups, TLS termination, network isolation and OS patching are the operator's responsibility.

## Safe harbour

We will not pursue legal action against researchers who act in good faith, avoid privacy
violations, avoid destructive testing, and give us reasonable time to fix an issue before public
disclosure.
