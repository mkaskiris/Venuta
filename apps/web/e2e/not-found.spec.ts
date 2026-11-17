import { expect, test } from '@playwright/test'
import { signInPage } from './arrange'
import { screenshots } from './shots'

test('an unknown URL shows the not-found screen with a link home', async ({ page }) => {
  const shot = screenshots(page)

  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await shot('not-found')

  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('a signed-in Person sees the not-found screen for an unknown URL', async ({ page }) => {
  await signInPage(page, 'Ada Lovelace')
  const shot = screenshots(page)

  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await shot('signed-in-not-found')

  await page.goto('/orgs/no-such-org')
  await expect(page.getByRole('heading', { name: 'Organization not found' })).toBeVisible()
  await shot('unknown-org')
})
