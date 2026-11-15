import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir: 'C:\\Users\\HP\\Coding Projects\\venuta\\apps\\web\\e2e',
  testMatch: 'profile.spec.ts',
  outputDir: 'C:\\Users\\HP\\AppData\\Local\\Temp\\pr-shots-IoRJnq\\results',
  reporter: 'list',
  workers: 1,
  use: {
    baseURL: 'http://localhost:3000',
    viewport: { width: 1280, height: 800 },
    video: { mode: 'on', size: { width: 1280, height: 800 } },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
