import { defineConfig, devices } from '@playwright/test'

// E2E needs Postgres + Mailpit (`pnpm db:up`, `pnpm db:migrate`) and the app's variables, from
// the environment or apps/web/.env.local (copy .env.example). Run with `pnpm --filter @venuta/web e2e`.

// E2E_PORT moves the app off 3000, so factory jobs can run side by side.
try {
  process.loadEnvFile('.env.local')
} catch {}
const port = Number(process.env.E2E_PORT ?? 3000)
const appUrl = `http://localhost:${port}`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: appUrl,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // The built app, not `vite dev`: dev compiles modules on first request, which
  // under parallel workers outlasts expect timeouts on client-fetched data.
  webServer: {
    // strictPort: on a busy port, fail rather than serve on another one Playwright never polls.
    command: `pnpm build && dotenv -e .env.local -- vite preview --port ${port} --strictPort`,
    // The Cloudflare plugin bakes the app's variables in at build time from .env files only,
    // unless told to include process.env; this lets CI and factory jobs use plain variables.
    env: { CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true' },
    url: appUrl,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
})
