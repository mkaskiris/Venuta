import { password, personWithPassword } from './arrange'
import { expect, test } from './fixtures'
import { layoutShots } from './layout'
import { linkInEmailTo } from './mailpit'
import { gotoHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'

test('a Person who forgot their password resets it by email and signs in with the new one', async ({
  page,
  request,
}) => {
  const { email } = await personWithPassword(request, 'Ada Lovelace')
  const newPassword = 'a brand new passphrase'
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, '/sign-in')
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await layoutShots(page, shot, 'forgot-password')
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await shot('check-email')

  const resetLink = await linkInEmailTo(email, 'Reset your Venuta password')
  expect(resetLink).toContain('/api/auth/reset-password/')
  await gotoHydrated(page, resetLink)
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible()
  await page.getByLabel('New password').fill(newPassword)
  await layoutShots(page, shot, 'set-new-password')
  await page.getByRole('button', { name: 'Set password' }).click()
  await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible()
  await shot('password-changed')

  await gotoHydrated(page, resetLink)
  await expect(page.getByRole('heading', { name: 'Link expired or invalid' })).toBeVisible()
  await shot('link-used')

  await gotoHydrated(page, '/sign-in')
  await signIn(page, email, password)
  await expect(page.getByText('Incorrect email or password.')).toBeVisible()
  await signIn(page, email, newPassword)
  await expect(page.getByText(`Signed in as Ada Lovelace (${email})`)).toBeVisible()
  await shot('signed-in')
})
