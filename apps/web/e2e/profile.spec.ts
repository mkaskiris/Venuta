import { randomUUID } from 'node:crypto'
import { expect, test } from './fixtures'
import { linkInEmailTo } from './mailpit'
import { gotoHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'

test('a signed-in Person edits their Profile', async ({ page }) => {
  const email = `${randomUUID()}@example.com`
  const password = 'correct horse battery staple'
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, '/profile')
  await expect(page).toHaveURL(/\/sign-in/)
  await shot('signed-out-redirect')

  await gotoHydrated(page, '/sign-up')
  await page.getByLabel('Name').fill('Grace Hopper')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign up' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await gotoHydrated(page, await linkInEmailTo(email))
  await gotoHydrated(page, '/profile')
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Fprofile$/)
  await signIn(page, email, password)
  await expect(page).toHaveURL(/\/profile$/)
  await expect(page.getByLabel('Name')).toHaveValue('Grace Hopper')
  await shot('new-profile')

  await page.getByLabel('Name').fill('Grace Brewster Hopper')
  await page.getByLabel('Headline').fill('Rear admiral')
  await page.getByLabel('Company').fill('US Navy')
  await page.getByLabel('Photo URL').fill('javascript:alert(1)')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Enter a link starting with http:// or https://')).toBeVisible()
  await shot('invalid-photo-rejected')

  await page.getByLabel('Photo URL').fill('https://example.com/grace.png')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await shot('profile-saved')

  await page.getByRole('link', { name: 'Back to home' }).click()
  await expect(page.getByText('Signed in as Grace Brewster Hopper')).toBeVisible()
  await shot('home-shows-new-name')

  await page.getByRole('link', { name: 'Your profile' }).click()
  await page.reload()
  await expect(page.getByLabel('Name')).toHaveValue('Grace Brewster Hopper')
  await expect(page.getByLabel('Headline')).toHaveValue('Rear admiral')
  await expect(page.getByLabel('Company')).toHaveValue('US Navy')
  await expect(page.getByLabel('Photo URL')).toHaveValue('https://example.com/grace.png')
  await shot('saved-after-reload')
})
