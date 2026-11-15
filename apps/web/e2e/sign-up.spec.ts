import { randomInt, randomUUID } from 'node:crypto'
import { expect, type Page, test } from '@playwright/test'
import { linkInEmailTo } from './mailpit'

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('a visitor signs up, verifies their email, signs in and signs out', async ({ page }) => {
  const email = `${randomUUID()}@example.com`
  const password = 'correct horse battery staple'
  // Its own client IP, so a rerun isn't rate limited by the last one.
  await page.setExtraHTTPHeaders({
    'cf-connecting-ip': `10.0.${randomInt(256)}.${randomInt(1, 255)}`,
  })

  await page.goto('/sign-up')
  await page.getByLabel('Name').fill('Ada Lovelace')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign up' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()

  // Signing in before verifying offers to resend the email. Resend signs in again
  // with the same password, which sends a fresh link; that link works.
  await page.goto('/sign-in')
  await signIn(page, email, password)
  await expect(page.getByText('Verify your email first')).toBeVisible()
  await page.getByRole('button', { name: 'Resend email' }).click()
  await expect(page.getByText('Email sent. Check your inbox.')).toBeVisible()

  await page.goto(await linkInEmailTo(email))
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()

  await page.getByRole('link', { name: 'Sign in' }).click()
  await signIn(page, email, password)
  await expect(page.getByText(`Signed in as Ada Lovelace (${email})`)).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
})
