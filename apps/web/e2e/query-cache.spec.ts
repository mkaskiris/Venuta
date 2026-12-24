import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addSession,
  addSpeaker,
  createEvent,
  createOrg,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { cropper, pick, pickerOf, quadrants } from './image-picker'
import { navigateInApp, preloadInApp } from './router'
import { gotoHydrated, refocusSlowly, signIn } from './session'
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

/** A Draft Event whose workspace the page's owner opens under a faked clock. */
async function draftWorkspace(page: Page) {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await page.clock.install()
  return { owner, org, slug, url: `/orgs/${org.slug}/events/${slug}` }
}

test('a slow refetch does not undo a Speaker move, and the next move builds on it', async ({
  page,
}) => {
  const { owner, org, slug, url } = await draftWorkspace(page)
  for (const name of ['Ada', 'Grace', 'Hedy']) await addSpeaker(owner, org, slug, { name })
  const speakers = page.getByRole('main').getByRole('listitem')
  const shot = screenshots(page)

  await gotoHydrated(page, `${url}/speakers`)
  await expect(speakers).toContainText(['Ada', 'Grace', 'Hedy'])
  const answer = await refocusSlowly(page, 'event/speakers')
  await page.getByRole('button', { name: 'Move Hedy up' }).click()
  await expect(speakers).toContainText(['Ada', 'Hedy', 'Grace'])
  await answer()
  await page.getByRole('button', { name: 'Move Ada down' }).click()
  await expect(speakers).toContainText(['Hedy', 'Ada', 'Grace'])
  await shot('both-moves-kept')
  const saved = await owner.rpc<{ name: string }[]>('event/speakers', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
  })
  expect(saved.map(({ name }) => name)).toEqual(['Hedy', 'Ada', 'Grace'])
})

test('a slow refetch does not hide a Ticket Type just added', async ({ page }) => {
  const { url } = await draftWorkspace(page)
  const ticketTypes = page.getByRole('main').getByRole('listitem')
  const dialog = page.getByRole('dialog')
  const shot = screenshots(page)

  await gotoHydrated(page, `${url}/tickets`)
  await expect(ticketTypes).toContainText(['General admission'])
  const answer = await refocusSlowly(page, 'event/ticketTypes')
  await page.getByRole('button', { name: 'Add ticket type' }).click()
  await dialog.getByLabel('Name').fill('VIP')
  await dialog.getByLabel('Price including VAT (EUR)').fill('0')
  await dialog.getByRole('button', { name: 'Save ticket type' }).click()
  await expect(dialog).toHaveCount(0)
  await answer()
  await expect(ticketTypes).toContainText(['General admission', 'VIP'])
  await shot('ticket-type-kept')
})

test('a slow refetch does not bring back a deleted Session, and one added elsewhere still shows', async ({
  page,
}) => {
  const { owner, org, slug, url } = await draftWorkspace(page)
  const session = { day: 1, startsAt: '09:00', endsAt: '10:00' }
  await addSession(owner, org, slug, { ...session, title: 'Keynote' })
  await addSession(owner, org, slug, { ...session, title: 'Lunch' })
  const sessions = page.getByRole('main').getByRole('listitem')
  const confirm = page.getByRole('alertdialog')
  const shot = screenshots(page)

  await gotoHydrated(page, `${url}/agenda`)
  await expect(sessions).toContainText(['Keynote', 'Lunch'])
  const answer = await refocusSlowly(page, 'event/sessions')
  await addSession(owner, org, slug, { ...session, title: 'Panel' })
  await page.getByRole('button', { name: 'Delete Lunch' }).click()
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toHaveCount(0)
  await answer()
  await expect(sessions).toContainText(['Keynote', 'Panel'])
  await expect(sessions).toHaveCount(2)
  await shot('session-stays-deleted')
})

test('a slow refetch does not turn a just-published Event back into a Draft', async ({ page }) => {
  const { url } = await draftWorkspace(page)
  const published = page.getByText('Published', { exact: true })
  const shot = screenshots(page)

  await gotoHydrated(page, url)
  const answer = await refocusSlowly(page, 'event/get')
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(published).toBeVisible()
  await answer()
  await expect(published).toBeVisible()
  await shot('still-published')
})

test('a slow refetch does not bring back the old headline on the next visit to the Profile', async ({
  page,
}) => {
  await signInPage(page, 'Grace Hopper')
  const headline = page.getByLabel('Headline')
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, '/profile')
  const answer = await refocusSlowly(page, 'profile/get')
  await headline.fill('Rear admiral')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await answer()
  await page.getByRole('link', { name: 'Back to home' }).click()
  await expect(page.getByText('Signed in as Grace Hopper')).toBeVisible()
  await navigateInApp(page, '/profile')
  await expect(headline).toHaveValue('Rear admiral')
  await shot('headline-kept')
})

test('a slow refetch does not hide a new Profile photo', async ({ page }) => {
  await signInPage(page, 'Grace Hopper')
  const picker = pickerOf(page, 'Photo')
  const photo = picker.locator('[data-slot=avatar] img')
  const headerPhoto = page.getByRole('banner').locator('[data-slot=avatar] img')
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, '/profile')
  const answerProfile = await refocusSlowly(page, 'profile/get')
  const answerMe = await refocusSlowly(page, 'me')
  await pick(picker, 'Upload', 'me.png', await quadrants(page))
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(cropper(page)).toHaveCount(0)
  await answerProfile()
  await answerMe()
  await expect(photo).toBeVisible()
  await expect(headerPhoto).toBeVisible()
  await shot('photo-kept')
})

test('a slow refetch does not bring back the old Org name', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  const answer = await refocusSlowly(page, 'org/get')
  await page.getByLabel('Name').fill('Acme Events')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await answer()
  await expect(page.getByRole('heading', { name: 'Acme Events' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Acme Events owner/i })).toBeVisible()
  await shot('name-kept')
})

test('a slow refetch does not hide a new Org logo', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const picker = pickerOf(page, 'Logo')
  const logo = '[data-slot=org-logo]'
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  const answer = await refocusSlowly(page, 'org/get')
  await pick(picker, 'Upload', 'logo.png', await quadrants(page))
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(cropper(page)).toHaveCount(0)
  await answer()
  await expect(picker.locator(logo)).toBeVisible()
  await expect(page.getByRole('banner').locator(logo)).toBeVisible()
  await shot('logo-kept')
})
