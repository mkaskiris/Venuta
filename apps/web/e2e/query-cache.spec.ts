import { createOrg, signedInPerson, signInPage } from './arrange'
import { expect, test } from './fixtures'
import { navigateInApp, preloadInApp } from './router'
import { gotoHydrated, signIn } from './session'
import { screenshots } from './shots'

test('fresh data is not refetched on a preload or a refocus', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}`)
  await page.getByRole('button', { name: /Acme owner/i }).click()
  await expect(
    page.getByRole('navigation', { name: 'Your organizations' }).getByRole('link'),
  ).toHaveText('Acme')
  await shot('org-page')
  await page.keyboard.press('Escape')

  const calls: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/rpc/')) calls.push(pathname.slice('/api/rpc/'.length))
  })

  // The Events loader reads the Org's org.get, already cached, and prefetches the
  // Events list, which isn't yet.
  await preloadInApp(page, `/orgs/${org.slug}/events`)
  await preloadInApp(page, `/orgs/${org.slug}/events`)
  // TanStack Query's focusManager refetches stale queries on visibilitychange.
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))

  await page.getByRole('link', { name: 'Events', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Events' })).toBeVisible()
  expect(calls).toEqual(['event/listOfOrg'])
  await shot('events-page')
})

test("a Person who signs in after another in the same tab sees none of the other's cached Orgs", async ({
  page,
  request,
}) => {
  const olive = await signInPage(page, 'Olive Owner')
  const oliveOrg = await createOrg(olive, { name: 'Olive Org' })
  const bea = await signedInPerson(request, 'Bea Other')
  await createOrg(bea, { name: 'Bea Org' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${oliveOrg.slug}`)
  await expect(page.getByRole('heading', { name: 'Olive Org' })).toBeVisible()
  await shot('first-person-org-page')

  await navigateInApp(page, '/')
  await page.getByRole('button', { name: 'Olive Owner' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('link', { name: 'Sign in' }).click()
  await signIn(page, bea.email, 'correct horse battery staple')
  const switcher = page.getByRole('navigation', { name: 'Your organizations' })
  await expect(switcher.getByRole('link', { name: 'Bea Org' })).toBeVisible()
  await expect(switcher.getByRole('link', { name: 'Olive Org' })).toHaveCount(0)
  await shot('second-person-home')

  await navigateInApp(page, `/orgs/${oliveOrg.slug}`)
  await expect(page.getByRole('heading', { name: 'Organization not found' })).toBeVisible()
  await shot('first-person-org-not-found')
})
