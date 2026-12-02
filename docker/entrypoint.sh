#!/bin/sh
set -eu

# Apply migrations before starting the server, then disable the duplicate boot migration.
if [ -n "${DATABASE_URL:-}" ]; then
  node scripts/migrate.mjs
  export RUN_MIGRATIONS_ON_BOOT=false
fi

exec node server.js
