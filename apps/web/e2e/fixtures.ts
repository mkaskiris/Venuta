import { test as base, expect } from '@playwright/test'

/**
 * Playwright's `test`, failing any test whose page logs a `console.error`. Against `vite dev`
 * (pr-evidence) that includes React's dev-only warnings, which the production build drops.
 */
export const test = base.extend<{ expectedConsoleError: RegExp | null }>({
  expectedConsoleError: null,
  page: async ({ page, expectedConsoleError }, use) => {
    const errors: string[] = []
    page.on('console', (message) => {
      // The browser's own line for an HTTP error status; tests assert refusals through the UI.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
        if (!expectedConsoleError?.test(message.text())) errors.push(message.text())
      }
    })
    page.on('pageerror', (error) => errors.push(error.message))
    await use(page)
    expect(errors, 'console errors on the page').toEqual([])
  },
})

export { expect }
