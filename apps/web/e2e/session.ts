import { randomInt } from 'node:crypto'
import { expect, type Locator, type Page, type Route } from '@playwright/test'
import { codeFor } from './mailpit'

/** A client IP for `cf-connecting-ip` that no other test uses. */
export function newClientIp() {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`
}

/**
 * Gives the page its own client IP, so a rerun isn't rate limited by the last one. Every request
 * carries it: adding it with `page.route` instead makes each one wait for the test and turns off the
 * browser's cache. Another site refuses it on its own requests, so a spec that visits one removes it.
 */
export async function setOwnClientIp(page: Page, ip = newClientIp()) {
  await page.setExtraHTTPHeaders({ 'cf-connecting-ip': ip })
}

/** Fills in and submits the sign-in form on the current page, or the one it is opening. */
export async function signIn(page: Page, email: string, password: string) {
  // The page being left may have an Email field of its own.
  await page.getByLabel('Password').waitFor()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** The home page shows, with `name` signed in. */
export async function showsHome(page: Page, name: string) {
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('banner').getByRole('button', { name })).toBeVisible()
}

/** Fills in the email on the sign-up page and the code sent to it. */
export async function confirmEmail(page: Page, email: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByLabel('6-digit code').fill(await codeFor(email))
  await page.getByRole('button', { name: 'Continue' }).click()
}

/** The new password in `scope` comes right after `email`, marked so a password manager saves both. */
export async function savesWithPassword(scope: Locator, email: string) {
  const username = scope.getByLabel('Email')
  await expect(username).toHaveValue(email)
  await expect(username).toHaveAttribute('readonly')
  await expect(username).toHaveAttribute('autocomplete', 'username')
  await expect(scope.getByLabel('Password')).toHaveAttribute('autocomplete', 'new-password')
  const fields = await scope.locator('input').evaluateAll((inputs) => inputs.map(({ id }) => id))
  expect(fields).toEqual(['name', 'email', 'password'])
}

/** Navigates and waits for React to hydrate: typing or swiping before that is lost. */
export async function gotoHydrated(page: Page, url: string) {
  await page.goto(url)
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
}

/** Reloads and waits for React to hydrate. `pnpm check:shots` refuses a plain `reload()` in a spec. */
export async function reloadHydrated(page: Page) {
  await page.reload()
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
}

/** Reloads a page that isn't ours, such as Stripe Checkout, which never says it is hydrated. */
export async function reloadOutsidePage(page: Page) {
  await page.reload()
}

/** Holds the next request to `url`, or the next `times`, until the returned function is called. */
export async function holdRequest(page: Page, url: string, times = 1) {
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
    { times },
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
  await showTab(page)
  await (await refetched).finished()
}

/** TanStack Query's focusManager refetches stale queries on it. */
function showTab(page: Page) {
  return page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
}

/**
 * Like `refocus`, but holds the answers to `queries` once the server has read them. The returned
 * function delivers them, unless the page has dropped those refetches by then.
 */
export async function refocusSlowly(page: Page, ...queries: string[]) {
  await page.clock.fastForward(31_000)
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  const held = queries.map((query) => holdAnswer(page, query, released))
  await showTab(page)
  await Promise.all(held.map(({ read }) => read))
  return async () => {
    release()
    await Promise.all(held.map(({ settled }) => settled()))
  }
}

/** Holds the answer to the next `query` until `released`. `read` resolves once the server has read it. */
function holdAnswer(page: Page, query: string, released: Promise<void>) {
  let settled = Promise.resolve()
  const read = new Promise<void>((resolve, reject) => {
    const answer = async (route: Route) => {
      const response = await route.fetch()
      resolve()
      await released
      await route.fulfill({ response })
      // Null when the page dropped the refetch.
      await (await route.request().response())?.finished()
    }
    void page.route(
      `**/api/rpc/${query}*`,
      (route) => {
        settled = answer(route)
        settled.catch(reject)
        return settled
      },
      { times: 1 },
    )
  })
  return { read, settled: () => settled }
}
