import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { linkInEmailTo } from './mailpit'
import { signIn, useOwnClientIp } from './session'

/** Saves numbered screenshots of each step into `$SHOTS` when it is set. */
function screenshots(page: Page) {
  let step = 0
  return async (name: string) => {
    const dir = process.env.SHOTS
    if (!dir) return
    step++
    await page.screenshot({ path: path.join(dir, `${String(step).padStart(2, '0')}-${name}.png`) })
  }
}

test('a Person who forgot their password resets it by email and signs in with the new one', async ({
  page,
}) => {
  const email = `${randomUUID()}@example.com`
  const password = 'correct horse battery staple'
  const newPassword = 'a brand new passphrase'
  const shot = screenshots(page)
  await useOwnClientIp(page)

  // A verified Person.
  await page.goto('/sign-up')
  await page.getByLabel('Name').fill('Ada Lovelace')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign up' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await page.goto(await linkInEmailTo(email))
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()

  await page.goto('/sign-in')
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await shot('forgot-password')
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await shot('check-email')

  const resetLink = await linkInEmailTo(email, 'Reset your Venuta password')
  expect(resetLink).toContain('/api/auth/reset-password/')
  await page.goto(resetLink)
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible()
  await page.getByLabel('New password').fill(newPassword)
  await shot('set-new-password')
  await page.getByRole('button', { name: 'Set password' }).click()
  await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible()
  await shot('password-changed')

  await page.goto(resetLink)
  await expect(page.getByRole('heading', { name: 'Link expired or invalid' })).toBeVisible()
  await shot('link-used')

  await page.goto('/sign-in')
  await signIn(page, email, password)
  await expect(page.getByText('Incorrect email or password.')).toBeVisible()
  await signIn(page, email, newPassword)
  await expect(page.getByText(`Signed in as Ada Lovelace (${email})`)).toBeVisible()
  await shot('signed-in')
})
