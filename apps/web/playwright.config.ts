import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

// E2E needs Postgres + Mailpit (`pnpm db:up`, `pnpm db:migrate`) and the app's variables in the
// environment (see .env.example). Run with `pnpm --filter @venuta/web e2e`.

// The app and the specs share it: a spec signs the Stripe webhooks it delivers (e2e/stripe.ts).
process.env.STRIPE_WEBHOOK_SECRET ??= 'whsec_e2e_only_not_a_secret'

// E2E_PORT moves the app off 3000, so factory jobs can run side by side.
const port = Number(process.env.E2E_PORT ?? 3000)
const appUrl = `http://localhost:${port}`

// Without a bucket in the environment (no RustFS), images go to an in-memory stand-in.
const imageStorePort = port + 1
const needsImageStore = !process.env.S3_ENDPOINT
if (needsImageStore) {
  const endpoint = `http://localhost:${imageStorePort}`
  Object.assign(process.env, {
    S3_ENDPOINT: endpoint,
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'venuta',
    S3_ACCESS_KEY_ID: 'e2e',
    S3_SECRET_ACCESS_KEY: 'not-a-secret',
    IMAGE_BASE_URL: `${endpoint}/venuta`,
  })
}

// The design system page exists only in dev, so its spec runs against a dev server of its own.
const devPort = port + 2
const devUrl = `http://localhost:${devPort}`
const designSystemSpec = /design-system\.spec\.ts/

// CI's split (.github/workflows/ci.yml); unset runs everything. Checkout runs apart because it waits
// on Stripe's pages, so its few tests take a quarter of the suite's time.
const checkoutSpec = /\/checkout\.spec\.ts$/
const part = process.env.E2E_PART
if (part && !['checkout', 'design-system', 'rest'].includes(part)) {
  throw new Error(`Unknown E2E_PART "${part}"`)
}
const runsApp = part !== 'design-system'
const runsDesignSystem = !part || part === 'design-system'

// Set by e2e/webkit.mjs, which serves Safari's engine from Docker.
const webkitServer = process.env.E2E_WEBKIT_SERVER
const browser = webkitServer
  ? { ...devices['Desktop Safari'], connectOptions: { wsEndpoint: webkitServer } }
  : devices['Desktop Chrome']

// Playwright matches a filter against each spec's whole path, so one that also matches this folder's
// path, such as a word from a worktree's name, would run every spec.
const e2eDir = fileURLToPath(new URL('./e2e/', import.meta.url))
const tooWide = process.argv
  .slice(2)
  .find(
    (arg, i, args) =>
      !/^-/.test(arg) &&
      !/^--?[\w-]+$/.test(args[i - 1] ?? '') &&
      arg !== 'test' &&
      new RegExp(arg, 'i').test(e2eDir),
  )
if (tooWide) {
  throw new Error(`The filter "${tooWide}" matches every spec's path; use e2e/<name>.spec`)
}

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: appUrl,
    trace: 'retain-on-failure',
    // With the stills of `shot()` (e2e/shots.ts), for showing motion to a reviewer.
    video: process.env.SHOTS ? { mode: 'on', size: { width: 1280, height: 720 } } : 'off',
  },
  projects: [
    {
      name: webkitServer ? 'webkit' : 'chromium',
      testMatch: part === 'checkout' ? checkoutSpec : /\.spec\.ts$/,
      testIgnore: part === 'rest' ? [designSystemSpec, checkoutSpec] : designSystemSpec,
      use: { ...browser },
    },
    {
      name: 'design-system',
      testMatch: designSystemSpec,
      use: { ...browser, baseURL: devUrl },
    },
  ].filter(({ name }) => (name === 'design-system' ? runsDesignSystem : runsApp)),
  // The built app, not `vite dev`: dev compiles modules on first request, which
  // under parallel workers outlasts expect timeouts on client-fetched data.
  webServer: [
    ...(runsApp
      ? [
          {
            // Its own folder: `pnpm verify` rebuilds `dist`, which would break a run being served from it.
            // strictPort: on a busy port, fail rather than serve on another one Playwright never polls.
            command: `vite build --outDir dist-e2e && vite preview --outDir dist-e2e --port ${port} --strictPort`,
            url: appUrl,
            reuseExistingServer: !process.env.CI,
            timeout: 300_000,
          },
        ]
      : []),
    ...(runsDesignSystem
      ? [
          {
            command: `vite dev --port ${devPort} --strictPort`,
            // Polling the page itself also compiles it before the spec opens it.
            url: `${devUrl}/design-system`,
            reuseExistingServer: !process.env.CI,
            timeout: 120_000,
          },
        ]
      : []),
    ...(needsImageStore
      ? [{ command: `node e2e/image-store.mjs ${imageStorePort}`, port: imageStorePort }]
      : []),
  ],
})
