# FAQ

## Is TokenBurn free?

Yes. The core is **AGPL-3.0-only** and the examples, SDK-style helpers and OpenAPI schema are
**Apache-2.0**. You can self-host it without paying for a license or a hosted service. If you modify
the core and make it available to users over a network, the AGPL's source-offer obligations apply.
Read [licensing.md](./licensing.md) for the plain-language summary and the full `LICENSE`.

## Do I need a provider API key?

Not for the demo. The in-process mock provider (`TOKENBURN_MOCK_PROVIDER=true`) produces synthetic
completions and priced usage without any network call. For real gateway calls, configure a provider
key in **Settings → Providers** or an operator environment variable such as `OPENAI_API_KEY`. If you
only report usage from your own application, the provider key stays in your application.

## Does TokenBurn proxy my prompts?

Only if you use the gateway (`POST /api/v1/chat/completions`). In that mode the prompt passes through
the process to the selected provider and is not stored by TokenBurn. If you use report-only ingestion
(`POST /api/v1/events`), no prompt is sent at all. In both cases, do not put prompts, outputs or
personal data in metadata.

## Which providers are supported?

OpenAI, Anthropic, Google Gemini, Groq and Mistral adapters are included, plus the local mock
provider. Any OpenAI-compatible client can use the gateway. Check `GET /api/v1/models` for the active
catalog; a model that is not in the catalog cannot be priced.

## Does the gateway support embeddings, images or the Responses API?

The gateway implements OpenAI-compatible **chat completions** (including streaming, tools and response
format). Other provider endpoints are not exposed by the gateway. The pricing catalog includes a
small number of non-chat models for cost ingestion, but that is separate from gateway routing.

## Do I need Redis?

No. Without Upstash Redis, rate limits use process memory and the provider circuit breaker is
in-process. That is correct for one app instance. Set both `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` only if you are adding a shared limiter; circuit state still stays per
instance.

## Can I run multiple app instances?

The supported topology is one app instance. Running more than one without a shared rate-limit store
allows roughly N× the configured request rate, and circuit state diverges. See
[deployment.md](./deployment.md#single-instance-behaviour).

## Is it multi-tenant?

The default is a single organization with no public signup. `TOKENBURN_TENANCY=multi` plus
`TOKENBURN_ALLOW_SIGNUP=true` enables public signup, and tenant isolation is enforced by
organization-scoped queries. The single-instance, single-organization topology is the supported
community deployment.

## Where is my data stored?

In PostgreSQL. Local development and tests can use embedded PGlite under `.data/pg`, but production
refuses to start without `DATABASE_URL`. Backups are the operator's responsibility; see
[backup-restore.md](./backup-restore.md).

## Does TokenBurn send telemetry?

No. The application does not phone home, embed third-party analytics, or send prompts, usage, keys or
personal data to the maintainers. Adoption measurement proposals are documented in
[adoption.md](./adoption.md); they are opt-in and not implemented in 2.5.1.

## Why do mock events show a cost?

The mock provider has fixture pricing so the full pipeline can be exercised. Those rows are synthetic,
never marked verified, and never counted as provider-reported usage or realized savings. The UI and
CSV exports label them.

## How do I reset my admin password?

There is no email-based reset and no self-service password change in 2.5.1. Choose a strong password
during setup and store it safely. If you are locked out, restore a backup or ask a database
administrator to rotate the owner's scrypt hash. Plan an operator recovery procedure before you rely
on the instance.

## How do I upgrade?

Back up the database first, then:

```bash
git pull
docker compose build
docker compose up -d
```

The entrypoint applies pending migrations before serving. Check the release notes and
[deployment.md](./deployment.md#upgrades).

## How do I expose it to the internet?

Put a TLS-terminating proxy (Caddy, nginx, Traefik or a cloud load balancer) in front of the app, set
`TOKENBURN_BASE_URL` to the HTTPS origin, and publish only the proxy. Keep the app and PostgreSQL off
the public interface. See [deployment.md](./deployment.md#reverse-proxy-and-tls).

## Is there a hosted or cloud version?

No hosted service is provided by this repository. You run it yourself. The commercial edition
boundary, if one exists, is not part of the community runtime.

## Is there an SDK?

There is no separate SDK package yet. The HTTP API is small, OpenAI-compatible for chat completions,
and the OpenAPI schema is in [openapi.yaml](./openapi.yaml). Runnable examples live in
[`examples/`](../examples/README.md).

## How can I contribute or report a bug?

See [CONTRIBUTING.md](../CONTRIBUTING.md), the issue templates in `.github/ISSUE_TEMPLATE`, and
[SECURITY.md](../SECURITY.md) for vulnerabilities. Documentation fixes and reproducible bug reports
are especially useful.

## Why is the version in `/api/v1/health` different from an old screenshot?

The health endpoint reads `package.json`, so it reports the running release. Screenshots are labelled
with the UI generation they came from.
