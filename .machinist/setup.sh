#!/bin/sh
# Prepares a factory job's clone: dependencies, the root .env.local and a fresh,
# migrated database, so `pnpm verify` and e2e run as they do locally. The factory
# sets TEST_DATABASE_URL and MAILPIT_URL; it never sets DATABASE_URL. Later steps'
# `pnpm` (a mise shim) loads .env.local through mise.toml.
# Jobs run side by side in one container, so each gets its own database and port.
set -eu

pnpm install --frozen-lockfile

# One database per job, recreated on every run of it (a reply or a retry).
db="venuta_$(printf '%s' "${MACHINIST_BRANCH:-local}" | tr -c 'a-zA-Z0-9\n' '_' | tr 'A-Z' 'a-z')"
psql "$TEST_DATABASE_URL" -q -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" -c "CREATE DATABASE \"$db\""
database_url=$(node -e 'const u = new URL(process.argv[1]); u.pathname = "/" + process.argv[2]; console.log(u.href)' "$TEST_DATABASE_URL" "$db")

port=$(node -e 'const s = require("node:net").createServer().listen(0, () => { console.log(s.address().port); s.close() })')

cat > .env.local <<ENV
DATABASE_URL=$database_url
MAILPIT_URL=$MAILPIT_URL
E2E_PORT=$port
BETTER_AUTH_URL=http://localhost:$port
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
ENV

DATABASE_URL="$database_url" pnpm db:migrate
