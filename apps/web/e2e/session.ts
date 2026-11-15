import { randomInt } from 'node:crypto'
import type { Page } from '@playwright/test'

/** Gives the page its own client IP, so a rerun isn't rate limited by the last one. */
export async function useOwnClientIp(page: Page) {
  await page.setExtraHTTPHeaders({
    'cf-connecting-ip': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
  })
}

/** Fills in and submits the sign-in form on the current page. */
export async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
