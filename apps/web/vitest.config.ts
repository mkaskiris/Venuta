import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so tests run in Node without the Cloudflare,
// Start and Paraglide plugins. Integration tests need Postgres: `pnpm db:up`.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ['src/**/*.test.ts'],
    globalSetup: ['./src/testing/global-setup.ts'],
    setupFiles: ['./src/testing/setup.ts'],
    testTimeout: 20_000,
  },
})
