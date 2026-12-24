import { randomInt } from 'node:crypto'
import type { Page } from '@playwright/test'

/** A client IP for `cf-connecting-ip` that no other test uses. */
export function newClientIp() {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`
}

/**
 * Gives the page its own client IP, so a rerun isn't rate limited by the last one. Only on the
 * app's own requests: on a cross-origin one the header fails CORS, so fonts and PostHog don't load.
 */
export async function setOwnClientIp(page: Page, ip = newClientIp()) {
  await page.route('/**', (route) =>
    route.continue({ headers: { ...route.request().headers(), 'cf-connecting-ip': ip } }),
  )
}

/** Fills in and submits the sign-in form on the current page. */
export async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Navigates and waits for React to hydrate, so the first click isn't lost on a server-rendered page. */
export async function gotoHydrated(page: Page, url: string) {
  await page.goto(url)
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
}

/** Holds the next request to `url` until the returned function is called. */
export async function holdRequest(page: Page, url: string) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    url,
    async (route) => {
      await released
      await route.fallback()
    },
    { times: 1 },
  )
  return release
}

/**
 * Comes back to the tab once what it shows is stale, and waits for the oRPC `query`
 * (e.g. `event/get`) to be refetched. Needs a faked clock (`page.clock.install()`).
 */
export async function refocus(page: Page, query: string) {
  await page.clock.fastForward(31_000)
  const refetched = page.waitForResponse(`**/api/rpc/${query}*`)
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await (await refetched).finished()
}
