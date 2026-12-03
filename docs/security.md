# Security and data retention

This page is the operator-facing summary. The detailed review, findings and residual risks are in
[security-review.md](./security-review.md), and the disclosure process is in
[SECURITY.md](../SECURITY.md).

## What TokenBurn stores

| Data | Stored? | Notes |
| --- | --- | --- |
| Usage metadata | Yes | Provider, model, token counts, cost, latency, project/feature/environment, timestamps, small tags. |
| Prompts and completions | No, by default | `promptText` is accepted only for its length and optional hash; raw text is not persisted by normal paths. |
| Guardrail paths (if used) | Yes | Paths and hashes recorded for verification; not prompt bodies. |
| API keys | Hash only | SHA-256 hash, prefix and last four characters for display. |
| Provider credentials | Encrypted | AES-256-GCM with `ENCRYPTION_KEY`; the UI shows only the last four characters. |
| Passwords | Hash only | scrypt with a per-user salt. |
| Sessions | Hashed token | HttpOnly cookie; production uses `__Host-tb_session` with `Secure`, `Path=/` and no `Domain`. |
| Audit logs | Yes | Actor, action, target, IP and user agent for security-relevant changes. |
| Application logs | Yes | Structured JSON; credential-shaped values and sensitive field names are redacted. |

TokenBurn does not send telemetry to the project maintainers. There is no hidden analytics,
no phone-home call, and no third-party tracker in the app.

## Default retention

Retention is **indefinite** unless the operator prunes it. The community edition does not schedule
deletions automatically. A reasonable starting policy:

| Data | Suggested retention | Notes |
| --- | --- | --- |
| `usage_events` | 90–365 days | Aggregate or export before pruning. Costs are immutable. |
| `gateway_requests` | 30–180 days | Routing decisions, tokens and costs; no prompts. |
| `audit_logs` | 1–2 years | Security-relevant; restrict access. |
| Sessions | 30 days | Delete expired sessions on a schedule. |
| Application logs | 7–30 days | Keep request IDs for incidents; redact before shipping off-host. |
| Backups | Per policy | Encrypt at rest and test restores. |

Pruning is deliberately manual because a wrong cascade can destroy cost history. Take a backup, use
a date cutoff, and never delete pricing rows that historical events reference.

## Operator responsibilities

- Terminate TLS at a trusted proxy when the instance is reachable over a network. Do not expose
  plain HTTP outside localhost.
- Keep PostgreSQL on a private network; the supplied Compose file does not publish its port.
- Generate unique `AUTH_SECRET`, `ENCRYPTION_KEY` and database passwords. Back them up separately
  from the database.
- Complete first-run setup before exposing the instance. Treat the setup token and boot log as
  sensitive until then.
- Disable `TOKENBURN_MOCK_PROVIDER` before serving real usage.
- Run one app instance unless you have added a shared rate-limit store and accept per-instance
  circuit state.
- Patch the host, rebuild images for security updates, and run `npm audit --omit=dev`,
  `npm run secret:scan` and a restore test before upgrades.
- Do not send prompts, outputs, provider credentials or personal data in event metadata.

## Authentication and access

- Passwords use scrypt with per-user salts and constant-time verification.
- API keys are project- and environment-scoped, checked on every request, revocable immediately and
  rate-limited per key.
- Every query is scoped by organization; server actions check RBAC and write audit entries.
- Setup is available only while no user exists, is rate-limited, uses a one-time token and is
  invalidated after success.

## Reporting a vulnerability

Do not open a public issue with exploit details. Follow [SECURITY.md](../SECURITY.md). The preferred
channel is GitHub's private vulnerability reporting on the repository's **Security** tab.

## Known limitations

- No SOC 2, ISO 27001 or similar certification.
- No built-in TLS, WAF, backup scheduler or key-rotation automation.
- No email-based password reset; choose a strong password at setup and protect the owner account.
- The community edition is designed for a single app instance by default.
- Provider invoices include taxes, credits and discounts that the catalog does not model.

## Related

- [Security review](./security-review.md)
- [Deployment hardening](./deployment.md#hardening-checklist)
- [Backup and restore](./backup-restore.md)
- [Licensing](./licensing.md)
