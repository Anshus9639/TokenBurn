# Adoption measurement and the first ten users

This is a proposal for maintainers. Nothing in this document is enabled by default, and 2.5.1 does
not contain hidden telemetry.

## Principles

1. **No hidden collection.** Any network report is explicit, documented and off by default.
2. **No prompts, outputs, credentials or personal data.** Ever.
3. **Local first.** Most useful signals can be read from the operator's own instance.
4. **Opt-in only.** Anonymous install telemetry requires an explicit environment variable and a
   documented payload.
5. **Easy to remove.** One switch disables reporting; no queued retries after opt-out.

## What already exists

Operators can inspect their own installation without any external service:

```bash
curl -s http://localhost:3000/api/v1/health
curl -s http://localhost:3000/api/v1/models   # requires an API key
```

The health response reports service version, database backend, rate-limit backend, active/verified
pricing counts and whether the mock provider is enabled. This is enough for local diagnostics and
support requests.

## Proposed opt-in anonymous install ping

A future release could add an operator-controlled heartbeat:

```bash
TOKENBURN_ANONYMOUS_TELEMETRY=true
TOKENBURN_TELEMETRY_ENDPOINT=https://telemetry.example.org/v1/install
```

Suggested payload:

```json
{
  "schema": 1,
  "install_id": "random-uuid-stored-locally",
  "version": "2.5.1",
  "first_seen": "2026-12-03",
  "last_seen": "2026-12-03",
  "database": "postgres",
  "rate_limit": "memory",
  "tenancy": "single",
  "mock_provider": false,
  "usage_events_bucket": "1-100",
  "providers_configured_bucket": "1"
}
```

Rules:

- `install_id` is random, stored in the local database (or a `0600` file), and resets when the data
  directory is removed.
- Buckets, not exact counts. No organization name, user email, project name, model names, prices,
  prompts, IP addresses or API keys.
- At most one request per day; no retries after a failure.
- The endpoint is configurable so self-hosters can point at their own collector or leave it unset.
- The docs and release notes state exactly what is sent and how to opt out.
- If the maintainers ever publish aggregates, publish the query and the payload schema too.

Do not implement this by default. A public project that quietly phones home loses trust faster than
it gains metrics.

## Signals that need no telemetry

| Signal | Source | What it tells you |
| --- | --- | --- |
| Stars, forks, watchers | GitHub | Discovery, not usage |
| Clone and release-download counts | GitHub traffic/releases | Evaluation interest |
| Issue and discussion topics | GitHub | Friction and missing features |
| Time to first response | Maintainer workflow | Support quality |
| Documentation questions | Issues, support calls | Which docs are unclear |
| Opt-in interviews | Direct conversation | Why people stay or leave |

## Adoption funnel

Define the funnel before optimizing it:

1. **Discovered** — saw the repository, a post or a recommendation.
2. **Cloned or pulled the image** — started an evaluation.
3. **Setup completed** — created the first administrator.
4. **First event ingested** — the product actually worked.
5. **Second week of usage** — the instance is still receiving events.
6. **Integrated** — an application sends production or staging usage.
7. **Advocate** — wrote about it, opened a useful issue or contributed a fix.

The most important number is **time from clone to first event**. The five-minute quick start and the
`examples/usage-report` script exist to make that path short and observable.

## Practical plan for the first ten independent users

Do not optimize for a launch spike. Optimize for ten people who actually ingest an event.

### 1. Pick a narrow first audience

Start with people who already feel the problem:

- indie developers and small teams shipping LLM features;
- agencies running several client applications;
- maintainers of open-source LLM apps;
- cost-conscious teams using multiple providers;
- platform engineers who want a self-hosted cost dashboard without a sales call.

Avoid broad “AI observability” positioning at first. Lead with: **self-hosted cost visibility for
LLM apps in under five minutes, with no paid key required for the demo.**

### 2. Make the first ten conversations manual

For each prospect:

1. Send a short, personal message. Mention their project and why cost visibility might matter.
2. Ask for 15 minutes, or offer to run the Docker quick start with them.
3. Watch where they get stuck. Fix documentation, not just their setup.
4. Ask for one concrete outcome: “Would you send one real event this week?”
5. Follow up after seven days with one question: “Is it still running?”

A concierge onboarding call is worth more than a thousand anonymous page views at this stage.

### 3. Channels, in order

1. **Personal network and existing users** — highest conversion, lowest noise.
2. **Open-source projects with visible LLM usage** — offer a cost dashboard, not a rewrite.
3. **Communities where self-hosting is normal** — Hacker News “Show HN”, relevant subreddits,
   lobste.rs, provider community forums and Discords (follow each community's self-promotion rules).
4. **Short technical write-ups** — “What it costs to run a support agent”, “Why token counts are not
   invoices”, “A five-minute self-hosted cost dashboard”. Link the quick start, not a landing page.
5. **Newsletters and podcasts** — only after you have a demo and two or three user stories.

Do not mass-DM, astroturf, or post the same link everywhere on the same day.

### 4. Assets that reduce friction

- A 60–90 second screen recording of the five-minute path.
- Three screenshots: dashboard, analytics with the synthetic label, project API keys.
- A copy-paste `curl` for the first event.
- A one-page “what it does / what it does not do” document.
- A worked cost example with clearly labelled estimates.
- A troubleshooting page for the top five setup failures.

### 5. Success criteria for the first cohort

Track ten installs, not ten signups:

- 10 people complete setup;
- 10 send at least one event;
- 5 still send events after seven days;
- 3 agree to a 20-minute interview;
- 3 documentation or product fixes come directly from their feedback;
- 1 person is willing to write a short public note or give a testimonial.

If the numbers are lower, fix the path before adding features.

### 6. What not to do

- Do not add a hosted waitlist before the self-hosted path is reliable.
- Do not add a paid tier to the community repository.
- Do not claim provider-invoice reconciliation, SOC 2 or “production-proven at scale”.
- Do not add analytics that collect prompts or customer data.
- Do not optimize for stars at the expense of first-event completion.

## Related

- [Quick start](./quickstart.md)
- [Integration guide](./integrations.md)
- [FAQ](./faq.md)
- [Security and retention](./security.md)
