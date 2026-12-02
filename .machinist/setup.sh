#!/bin/sh
# Prepares a factory job's clone: dependencies, apps/web/.env.local and a migrated
# database, so `pnpm verify` and e2e run as they do locally. The factory sets
# TEST_DATABASE_URL and MAILPIT_URL; it never sets DATABASE_URL.
set -eu

pnpm install --frozen-lockfile

cat > apps/web/.env.local <<ENV
DATABASE_URL=$TEST_DATABASE_URL
MAILPIT_URL=$MAILPIT_URL
BETTER_AUTH_URL=http://localhost:3000
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
ENV

DATABASE_URL="$TEST_DATABASE_URL" pnpm db:migrate
