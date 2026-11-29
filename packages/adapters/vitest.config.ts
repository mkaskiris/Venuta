import { existsSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

// The Stripe adapter tests use the app's test-mode keys (STRIPE_SECRET_KEY,
// STRIPE_TEST_CONNECTED_ACCOUNT) and skip without them. Variables already set win.
const appEnv = new URL('../../apps/web/.env.local', import.meta.url)
if (existsSync(appEnv)) process.loadEnvFile(appEnv)

export default defineConfig({ test: { testTimeout: 30_000 } })
