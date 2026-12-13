import type { Page } from '@playwright/test'
import {
  addMember,
  createEvent,
  createOrg,
  publishEvent,
  publishedEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

async function fitsViewport(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  )
}

async function shellShots(page: Page, shot: ReturnType<typeof screenshots>, shell: string) {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await fitsViewport(page)
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation instanceof CSSTransition)
            .map((animation) => animation.finished),
        ),
      )
      await shot(`${shell}-${width}-${colorScheme}`)
    }
  }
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
  await shellShots(page, shot, 'public')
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
  const slug = await createEvent(person, first, { title: 'Design Assembly' })
  await publishEvent(person, first, slug)
  const shot = screenshots(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const url = `/events/${slug}`
  // The initial HTML should already show the Person, without flashing Sign in.
  const html = await (await page.request.get(url)).text()
  expect(html.split('</header>')[0]).toContain('Ada Lovelace')
  await gotoHydrated(page, url)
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
  const signOut = header.getByRole('button', { name: 'Sign out' })
  await page.route('/api/auth/sign-out', (route) => route.fulfill({ status: 503, json: {} }), {
    times: 1,
  })
  await signOut.click()
  await expect(header.getByRole('alert')).toBeVisible()
  await signOut.click()
  await expect(page).toHaveURL(/\/$/)
  await expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(account).toHaveCount(0)
  await shot('signed-out')
})

test('an owner navigates the Org and switches Orgs from Events', async ({ page, request }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const other = await createOrg(owner, { name: 'Studio West' })
  const staff = await signedInPerson(request, 'Stacy Staff')
  await addMember(owner, org, staff, 'staff')
  await createEvent(owner, org, { title: 'Design Assembly' })
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}/events`)
  const header = page.getByRole('banner')
  const switcher = header.getByRole('button', { name: /Northwind Collective owner/i })
  await expect(switcher).toBeVisible()
  const events = header.getByRole('link', { name: 'Events' })
  await expect(events).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('link', { name: 'Design Assembly' })).toBeVisible()
  await shellShots(page, shot, 'org')

  await header.getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('heading', { name: 'Invite a member' })).toBeVisible()
  await expect(header.getByRole('link', { name: 'Members' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(events).not.toHaveAttribute('aria-current')
  await expect(page.getByLabel('Role of Stacy Staff')).toBeVisible()
  await fitsViewport(page)
  await header.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByLabel('Name')).toHaveValue(org.name)
  await fitsViewport(page)
  await events.click()
  await expect(page.getByRole('link', { name: 'Design Assembly' })).toBeVisible()
  await switcher.click()
  const menu = header.getByRole('navigation', { name: 'Your organizations' })
  await expect(menu.getByRole('link', { name: other.name })).toBeVisible()
  await fitsViewport(page)
  await shot('switcher')
  await menu.getByRole('link', { name: other.name }).click()
  await expect(page.getByRole('heading', { name: other.name })).toBeVisible()
  await expect(header.getByRole('button', { name: /Studio West owner/i })).toBeVisible()
  await expect(header.getByRole('link', { name: 'Overview' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await fitsViewport(page)
  await shot('switched')
})
