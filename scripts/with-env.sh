#!/bin/sh
# Runs a command with the root .env.local, loaded by mise. A shell that finds `pnpm`
# before mise's shim gets none of it. Without mise (CI), the environment is already set.
if command -v mise >/dev/null 2>&1; then exec mise exec -- "$@"; fi
exec "$@"
