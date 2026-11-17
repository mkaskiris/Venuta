import { defineConfig, devices } from '@playwright/test'

// E2E needs Postgres + Mailpit (`pnpm db:up`, `pnpm db:migrate`) and
// apps/web/.env.local (copy .env.example). Run with `pnpm --filter @venuta/web e2e`.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // The built app, not `vite dev`: dev compiles modules on first request, which
  // under parallel workers outlasts expect timeouts on client-fetched data.
  webServer: {
    command: 'pnpm build && dotenv -e .env.local -- vite preview --port 3000',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
})
