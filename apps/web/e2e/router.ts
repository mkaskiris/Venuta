import type { Page } from '@playwright/test'

// TanStack Router sets its client instance on `window`. Tests drive it for what
// the UI does without a waitable signal (a hover preload) or has no link for.

interface RouterWindow {
  __TSR_ROUTER__: {
    preloadRoute: (options: { to: string }) => Promise<unknown>
    navigate: (options: { to: string }) => Promise<void>
  }
}

/** Preloads `path` as hovering a link to it does, and waits for its loaders. */
export function preloadInApp(page: Page, path: string) {
  return page.evaluate(
    (to) => (window as unknown as RouterWindow).__TSR_ROUTER__.preloadRoute({ to }),
    path,
  )
}

/** Navigates to `path` on the client, keeping the page's query cache. */
export function navigateInApp(page: Page, path: string) {
  return page.evaluate(
    (to) => (window as unknown as RouterWindow).__TSR_ROUTER__.navigate({ to }),
    path,
  )
}
