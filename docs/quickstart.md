# Five-minute quick start

This is the shortest path to a running TokenBurn instance, an administrator account, an API key and
a first usage event. It uses Docker Compose and the synthetic mock provider, so it needs **no
provider API key and no paid service**.

For production, use [deployment.md](./deployment.md) instead. For a non-container run, see the
[README](../README.md#local-development).

## Before you start

- Docker Engine 24+ with the Compose v2 plugin.
- Node.js 22 or 24 if you want the `init:docker` helper (it only generates secrets locally).
- Port `3000` free on the host.
- About 1 GB of RAM for the app and PostgreSQL.

No OpenAI, Anthropic or other provider account is required for this walkthrough.

## 1. Clone the repository and generate `.env`

```bash
git clone https://github.com/Anshus9639/TokenBurn.git
cd TokenBurn
npm run init:docker -- --demo
```

`init:docker` copies `.env.docker.example`, generates the three required secrets, sets
`TOKENBURN_BASE_URL=http://localhost:3000`, enables `TOKENBURN_MOCK_PROVIDER=true`, and writes
`.env` with mode `0600` where the platform supports it. It refuses to overwrite an existing `.env`.

<details>
<summary>Manual `.env` setup (no Node helper)</summary>

```bash
cp .env.docker.example .env
```

Set these values in `.env`:

```bash
POSTGRES_PASSWORD=<url-safe random value, for example: openssl rand -hex 24>
AUTH_SECRET=<at least 32 characters>
ENCRYPTION_KEY=<base64-encoded 32-byte key>
TOKENBURN_BASE_URL=http://localhost:3000
TOKENBURN_MOCK_PROVIDER=true
```

Generate the two cryptographic values with Node or OpenSSL:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"     # AUTH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"  # ENCRYPTION_KEY
```

</details>

`--demo` is for local evaluation only. Turn the mock provider off before serving real usage.

The helper refuses to run when `NODE_ENV=production`, so a production shell cannot accidentally
write demo settings. If you intentionally want it to generate a production `.env`, pass
`--allow-production` and review the generated values first; the manual path above is unaffected.
See [deployment.md](./deployment.md#docker-compose-quick-start).

## 2. Start the stack

```bash
docker compose up -d --build
docker compose ps
```

The first build takes a few minutes. Wait until `tokenburn-app-1` and `tokenburn-db-1` both report
`healthy`. Then check the API:

```bash
curl -s http://localhost:3000/api/v1/health
```

Expected: `"status":"ok"`, `"version":"2.5.1"`, `"database":"reachable"`,
`"databaseBackend":"postgres"` and `"mockProviderEnabled":true`.

## 3. Complete first-run setup

Open <http://localhost:3000>. It redirects to `/setup`.

Read the one-time token:

```bash
docker compose exec app cat /app/.data/setup-token
```

Enter the token, your name, organization, email and a password of at least 10 characters. Setup
creates one owner, one project, `production` and `development` environments, and a starter budget.

> **HTTPS note.** The container runs with `NODE_ENV=production`, so the session cookie is `Secure`.
> Browsers treat `http://localhost` as a secure context, so this local walkthrough works. Any other
> hostname over plain HTTP will not keep the session; use HTTPS there. See
> [deployment.md](./deployment.md#reverse-proxy-and-tls).

## 4. Create an API key

In the app, open **Projects → First Project → API keys → Create key**. Copy the key when it is
shown; only its hash is stored afterwards.

## 5. Send the first usage event

Set the URL and key in your shell. Replace the key with the one you copied.

POSIX shell:

```bash
export TOKENBURN_URL=http://localhost:3000
export TOKENBURN_KEY=tb_live_YOUR_KEY
```

PowerShell:

```powershell
$env:TOKENBURN_URL = "http://localhost:3000"
$env:TOKENBURN_KEY = "tb_live_YOUR_KEY"
```

Send a synthetic event:

```bash
curl -sS -X POST "$TOKENBURN_URL/api/v1/events" \
  -H "Authorization: Bearer $TOKENBURN_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "provider": "mock",
    "model": "echo-small",
    "inputTokens": 1000,
    "outputTokens": 300,
    "feature": "quickstart",
    "environment": "production",
    "idempotencyKey": "quickstart-1"
  }'
```

Expected: HTTP `201` and a `costUsd` greater than zero. Replaying the same `idempotencyKey` returns
`200` with `"duplicate": true` instead of double-counting.

Confirm the project totals:

```bash
curl -sS "$TOKENBURN_URL/api/v1/usage?groupBy=feature" \
  -H "Authorization: Bearer $TOKENBURN_KEY"
```

Expected: `"requests":1` and `"syntheticRequests":1` inside `totals`.

You can also run the bundled example, which sends an event, reads project usage and optionally
exercises the gateway:

```bash
TOKENBURN_URL=http://localhost:3000 TOKENBURN_KEY=tb_live_YOUR_KEY \
  npm run example:usage
```

The example sends a synthetic event, reads project totals and prints the stored provenance. Add
`-- --estimated` to report estimated usage without a provider call, or `-- --gateway` to exercise the
mock gateway.

## 6. See it in the UI

Open **Analytics** and look for the `quickstart` feature. The dashboard and analytics screens label
this traffic as synthetic; it is never counted as provider-reported usage or verified savings.

## If something goes wrong

| Symptom | Fix |
| --- | --- |
| `port is already allocated` | Set `APP_PORT=3001` in `.env`, then `docker compose up -d`. Open `http://localhost:3001`. |
| `app` is unhealthy | `docker compose logs app`. Usually a missing or malformed secret, or PostgreSQL still starting. |
| Setup token not found | `docker compose exec app ls -l /app/.data` and `docker compose logs app \| grep setup.token_generated`. |
| Login immediately returns to `/login` | You are using a non-localhost HTTP origin. Use HTTPS or `http://localhost`. |
| `401` from the API | The key is wrong, belongs to another project, or was revoked. Create a new key. |
| `400 mock_disabled` | `TOKENBURN_MOCK_PROVIDER` is not `true`. Enable it and restart, or use a real provider. |

More: [troubleshooting.md](./troubleshooting.md) and [FAQ](./faq.md).

## Next steps

- Integrate your application: [integration guide](./integrations.md).
- Understand cost labels: [pricing and provenance](./pricing-provenance.md).
- Move to PostgreSQL and HTTPS: [deployment](./deployment.md) and [PostgreSQL](./postgresql.md).
- Back up before you rely on the data: [backup and restore](./backup-restore.md).
