import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import { redPng } from '@venuta/core/testing'
import {
  addMember,
  createEvent,
  createOrg,
  priceTicketTypes,
  publishEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { oneMore } from './buying'
import { expect, test } from './fixtures'
import { fitsViewport, settled } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const joinLink = 'https://meet.example.com/summit'

const previewLink = (page: Page) => page.getByRole('link', { name: 'Preview', exact: true })
const banner = (page: Page) =>
  page.getByRole('complementary', { name: 'This is a preview of a Draft.' })
const tickets = (page: Page) => page.getByRole('region', { name: 'Tickets' })

test('an owner renames a Draft, previews its public page, returns and publishes it', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme Events' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Sumit',
    category: 'Conference',
    description: 'Talks and workshops.',
    location: { kind: 'online', url: joinLink },
  })
  const url = `/orgs/${org.slug}/events/${slug}`
  const shot = screenshots(page)

  await gotoHydrated(page, url)
  await expect(previewLink(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(1)
  await shot('overview')

  // Cached with the old title, which the save must replace.
  await previewLink(page).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tech Sumit' })).toBeVisible()
  await page.goBack()

  await page.getByRole('link', { name: /^Details/ }).click()
  await page.getByLabel('Title').fill('Tech Summit')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await page.getByLabel('Description').fill('Not saved yet')
  await shot('details')

  await previewLink(page).click()
  await expect(page).toHaveURL(/\/tech-summit-[^/]+\/preview$/)
  await expect(page).toHaveTitle('Tech Summit · Venuta')
  await expect(banner(page)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Tech Summit' })).toBeVisible()
  await expect(page.getByText('Conference · Online')).toBeVisible()
  await expect(page.getByText(/May 20, 2099, 9:00\sAM GMT\+3/)).toBeVisible()
  await expect(page.getByText('Talks and workshops.')).toBeVisible()
  await expect(page.getByText(joinLink)).toHaveCount(0)
  await expect(tickets(page).getByRole('listitem')).toContainText('Free')
  await expect(oneMore(page, 'General admission')).toBeDisabled()
  await expect(tickets(page).getByRole('button', { name: 'Continue · Free' })).toBeDisabled()
  await shot('preview')

  const previewUrl = page.url()
  const html = await (await page.request.get(previewUrl)).text()
  expect(html).toContain('<meta name="robots" content="noindex"')
  expect((await request.get(`/events/${slug}`)).status()).toBe(404)

  // The workspace keeps what was typed but not saved.
  await page.goBack()
  await expect(page.getByLabel('Description')).toHaveValue('Not saved yet')
  await previewLink(page).click()
  await banner(page).getByRole('link', { name: 'Back to the Event' }).click()
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByRole('link', { name: 'View public page', exact: true })).toBeVisible()
  await expect(previewLink(page)).toHaveCount(0)
  await shot('published')

  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Event not found' })).toBeVisible()
  await expect(banner(page)).toHaveCount(0)
})

test('staff preview a Draft with a cover, a banner and a paid ticket from any section, on a phone too', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme Events' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { version } = await owner.rpc<{ version: number }>('event/get', event)
  await owner.upload('event/setImage', { ...event, slot: 'cover', version }, redPng)
  await owner.upload('event/setImage', { ...event, slot: 'banner', version: version + 1 }, redPng)
  await priceTicketTypes(slug, 12100)
  await addMember(owner, org, await signInPage(page, 'Sam Staff'), 'staff')
  const shot = screenshots(page)

  for (const section of [
    '',
    '/details',
    '/media',
    '/speakers',
    '/agenda',
    '/tickets',
    '/attendees',
  ]) {
    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}${section}`)
    await expect(previewLink(page)).toBeVisible()
  }
  await previewLink(page).click()
  await expect(banner(page)).toBeVisible()
  await expect(page.locator('[data-slot=cover-glow]')).toBeVisible()
  await expect(page.locator('[data-slot=ticket] img').first()).toBeVisible()
  await expect(page.getByText('Megaron')).toBeVisible()
  await expect(tickets(page).getByRole('listitem')).toContainText('€121.00')
  await expect(tickets(page).getByRole('button', { name: 'Continue · €121.00' })).toBeDisabled()
  await shot('desktop')

  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await settled(page)
  await shot('phone')
  await page.getByRole('button', { name: 'Get ticket' }).click()
  await tickets(page)
    .getByRole('button', { name: /^Continue/ })
    .scrollIntoViewIfNeeded()
  await settled(page)
  await shot('phone-tickets')
})

test('visitors, strangers and a Published Event get no preview', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme Events' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const url = `/orgs/${org.slug}/events/${slug}/preview`
  const shot = screenshots(page)

  await page.goto(url)
  await expect(page).toHaveURL(/\/sign-in\?/)
  await shot('signed-out')

  const stranger = await signInPage(page, 'Nora Stranger')
  await page.goto(url)
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await expect(page.getByText('Tech Summit')).toHaveCount(0)
  await shot('not-a-member')

  await addMember(owner, org, stranger, 'staff')
  await publishEvent(owner, org, slug)
  await page.goto(url)
  await expect(page.getByRole('heading', { name: 'Event not found' })).toBeVisible()
  await shot('already-published')
})
