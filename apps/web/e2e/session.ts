import { randomInt } from 'node:crypto'
import type { Page } from '@playwright/test'

/** A client IP for `cf-connecting-ip` that no other test uses. */
export function newClientIp() {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`
}

/** Gives the page its own client IP, so a rerun isn't rate limited by the last one. */
export async function useOwnClientIp(page: Page) {
  await page.setExtraHTTPHeaders({ 'cf-connecting-ip': newClientIp() })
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
