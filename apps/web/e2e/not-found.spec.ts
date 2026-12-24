import { createOrg, signInPage } from './arrange'
import { expect, test } from './fixtures'
import { layoutShots, mainButtonIs } from './layout'
import { navigateInApp } from './router'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test('an unknown URL shows the not-found screen with a link home', async ({ page }) => {
  const shot = screenshots(page)

  await gotoHydrated(page, '/no-such-page')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await layoutShots(page, shot, 'not-found')

  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page).toHaveURL(/\/$/)
})

// E2E runs the production build, where the dev-only design system page must not exist.
test('the design system page is not served in production', async ({ page }) => {
  const shot = screenshots(page)

  const response = await page.goto('/design-system')
  expect(response?.status()).toBe(404)
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await shot('design-system-not-found')
})

test('a signed-in Person sees the not-found screen for an unknown URL', async ({ page }) => {
  await signInPage(page, 'Ada Lovelace')
  const shot = screenshots(page)

  await gotoHydrated(page, '/no-such-page')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await shot('signed-in-not-found')

  await gotoHydrated(page, '/orgs/no-such-org')
  await expect(page.getByRole('heading', { name: 'Organization not found' })).toBeVisible()
  await layoutShots(page, shot, 'unknown-org')
})

test('a Member can return to Events from a missing Event', async ({ page }) => {
  const org = await createOrg(await signInPage(page, 'Ada Lovelace'), { name: 'Acme' })
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}/events/missing`)
  await expect(page.getByRole('heading', { name: 'Event not found' })).toBeVisible()
  await layoutShots(page, shot, 'unknown-event')
  await page.getByRole('link', { name: 'Back to Events' }).click()
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible()
})

test.describe('route error', () => {
  // React logs the loader error it catches, including on each theme change.
  test.use({ expectedConsoleError: /Service Unavailable/ })

  test('a Person can retry a page that failed to load', async ({ page }) => {
    await signInPage(page, 'Ada Lovelace')
    const shot = screenshots(page)
    await gotoHydrated(page, '/')
    await page.route('/api/rpc/profile/get', (route) => route.fulfill({ status: 503, json: {} }), {
      times: 1,
    })
    await navigateInApp(page, '/profile')
    await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible()
    await mainButtonIs(page, 'Try again')
    await layoutShots(page, shot, 'error')
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByLabel('Name')).toHaveValue('Ada Lovelace')
  })
})
