import { expect, test } from '@playwright/test'
import { screenshots } from './shots'

test('an unknown URL shows the not-found screen with a link home', async ({ page }) => {
  const shot = screenshots(page)

  // Under a static route: a URL starting with an unknown segment is an Org slug
  // (/$orgSlug), which has its own not-found screen.
  await page.goto('/sign-in/no-such-page')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await shot('not-found')

  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page).toHaveURL(/\/$/)
})
