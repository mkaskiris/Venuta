import type { Page } from '@playwright/test'
import { createOrg, publishedEvent, signInPage } from './arrange'
import { expect, test } from './fixtures'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

async function fitsViewport(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  )
}

test('a visitor can sign in or go home from a public Event', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Design Assembly' })
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  const header = page.getByRole('banner')
  const home = header.getByRole('link', { name: 'Venuta' })
  const signIn = header.getByRole('link', { name: 'Sign in' })
  await expect(home).toHaveAttribute('href', '/')
  await expect(home.locator('img')).toBeVisible()
  await expect(signIn).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Design Assembly' })).toBeVisible()
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await fitsViewport(page)
      await shot(`public-${width}-${colorScheme}`)
    }
  }
  await signIn.click()
  await expect(page).toHaveURL(/\/sign-in/)
  await home.click()
  await expect(page).toHaveURL(/\/$/)
})

test('a Person can reach each Org, their Profile and sign out from the public header', async ({
  page,
}) => {
  const person = await signInPage(page, 'Ada Lovelace')
  const first = await createOrg(person, { name: 'Northwind Collective' })
  const second = await createOrg(person, { name: 'Studio West' })
  const shot = screenshots(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, '/')
  const header = page.getByRole('banner')
  const account = header.getByRole('button', { name: 'Ada Lovelace' })
  await account.click()
  for (const org of [first, second]) {
    await expect(header.getByRole('link', { name: org.name })).toHaveAttribute(
      'href',
      `/orgs/${org.slug}`,
    )
  }
  await fitsViewport(page)
  await shot('account')
  await header.getByRole('link', { name: 'Your profile' }).click()
  await expect(page.getByLabel('Name')).toHaveValue('Ada Lovelace')
  await account.click()
  await header.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(account).toHaveCount(0)
  await shot('signed-out')
})
