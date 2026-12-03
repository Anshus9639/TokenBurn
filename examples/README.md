<!-- SPDX-License-Identifier: Apache-2.0 -->
# Examples

These examples are licensed under **Apache-2.0** (see [`LICENSE`](./LICENSE)) so they can be copied
into applications and SDKs. The TokenBurn application itself remains **AGPL-3.0-only**; see
[`../NOTICE`](../NOTICE) and [`../docs/licensing.md`](../docs/licensing.md).

| Example | What it shows |
| --- | --- |
| [`usage-report`](./usage-report) | Send one event, read project totals, and optionally call the mock gateway. No provider key required. |

All examples use only Node.js 22+ built-ins and plain `fetch`. They do not include provider
credentials, prompts, customer data or hidden telemetry.

## Run an example against a local stack

```bash
npm run init:docker -- --demo
docker compose up -d --build
```

Complete `/setup`, create a project API key, then:

```bash
TOKENBURN_URL=http://localhost:3000 TOKENBURN_KEY=tb_live_YOUR_KEY \
  node examples/usage-report/index.mjs
```

See the [five-minute quick start](../docs/quickstart.md) for the full path.
