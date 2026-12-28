import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import { redPng } from '@venuta/core/testing'
import {
  addMember,
  addTicketType,
  createEvent,
  createOrg,
  endEvent,
  priceTicketTypes,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { choose, menuOf } from './menu'
import { gotoHydrated, reloadHydrated } from './session'
import { screenshots } from './shots'

const main = (page: Page) => page.getByRole('main')
const row = (page: Page, name: RegExp) =>
  main(page).getByRole('listitem').getByRole('link', { name })
const publish = (page: Page) => main(page).getByRole('button', { name: 'Publish' })
const ready = (page: Page) => page.getByText('This Event is ready to publish.')
const review = (page: Page) => page.getByText('Review the tickets before you publish.')

test('an owner sees that a simple free Draft is ready, publishes it from Overview and takes it back', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const url = `/orgs/${org.slug}/events/${slug}`
  const shot = screenshots(page)
  const rows = [
    { name: /^Details Tech Summit Done$/, path: '/details' },
    { name: /^Media Optional$/, path: '/media' },
    { name: /^Speakers Optional$/, path: '/speakers' },
    { name: /^Agenda Optional$/, path: '/agenda' },
    { name: /^Ticket types General admission · Free$/, path: '/tickets' },
  ]

  await gotoHydrated(page, url)
  await expect(main(page).getByRole('listitem')).toHaveCount(rows.length)
  for (const { name, path } of rows) {
    await row(page, name).click()
    await expect(page).toHaveURL(`${url}${path}`)
    await page.goBack()
    await expect(ready(page)).toBeVisible()
  }
  await expect(review(page)).toHaveCount(0)
  await expect(publish(page)).toHaveCount(1)
  await publish(page).hover()
  await shot('ready')

  await publish(page).click()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  await expect(main(page).getByRole('listitem')).toHaveCount(0)
  await expect(publish(page)).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'View public page', exact: true })).toBeVisible()
  await expect(menuOf(page, 'Tech Summit')).toBeVisible()
  await shot('published')

  // From a page that opened Published, so nothing has loaded the Ticket Types.
  await reloadHydrated(page)
  await choose(page, 'Tech Summit', 'Move to Draft')
  await expect(ready(page)).toBeVisible()
  await expect(row(page, /^Ticket types General admission · Free$/)).toBeVisible()
  await expect(publish(page)).toBeEnabled()
  await publish(page).hover()
  await shot('back-to-draft')
})

test('an admin with a cover, a banner and a paid Ticket Type is asked to review Tickets, on a phone too', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const title = `Tech Summit ${'a'.repeat(100)}`
  const slug = await createEvent(owner, org, { title })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { version } = await owner.rpc<{ version: number }>('event/get', event)
  await owner.upload('event/setImage', { ...event, slot: 'cover', version }, redPng)
  await owner.upload('event/setImage', { ...event, slot: 'banner', version: version + 1 }, redPng)
  await priceTicketTypes(slug, 12100)
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await expect(row(page, /^Media Cover added · Banner added Done$/)).toBeVisible()
  await expect(row(page, /^Ticket types General admission · €121\.00$/)).toBeVisible()
  await expect(review(page)).toBeVisible()
  await expect(ready(page)).toHaveCount(0)
  await publish(page).hover()
  await shot('review')

  await addTicketType(owner, org, slug, { name: 'V'.repeat(120), priceCents: 0, vatRateBp: 0 })
  await page.setViewportSize({ width: 390, height: 844 })
  await reloadHydrated(page)
  const tickets = row(page, /^Ticket types General admission · €121\.00 V{120} · Free$/)
  await expect(tickets).toBeVisible()
  await fitsViewport(page)
  for (const link of await main(page).getByRole('listitem').getByRole('link').all()) {
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  }
  await publish(page).hover()
  await shot('review-on-a-phone')

  // The checklist doesn't hold Publish back: the server says why this one can't be.
  await publish(page).click()
  await expect(main(page).getByRole('alert')).toContainText('Stripe')
})

test('an owner whose Draft changed elsewhere reloads it from Overview and then publishes it', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
  const shot = screenshots(page)
  const refusal = main(page).getByRole('alert')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await expect(review(page)).toBeVisible()
  await renameEvent(owner, org, slug, 'Tech Summit by Ada')
  await publish(page).click()
  await expect(refusal).toHaveText(
    /This Event changed since you opened it\. Reload to see the latest version\./,
  )
  await refusal.scrollIntoViewIfNeeded()
  await shot('conflict')

  await refusal.getByRole('button', { name: 'Reload' }).click()
  await expect(row(page, /^Details Tech Summit by Ada Done$/)).toBeVisible()
  await expect(refusal).toHaveCount(0)
  await publish(page).click()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
})

test('an owner sees that an ended Draft cannot be published', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await endEvent(slug)
  const shot = screenshots(page)

  for (const path of ['/speakers', '']) {
    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}${path}`)
    await expect(page.getByText("This Event has ended, so it can't be published.")).toBeVisible()
    await expect(publish(page)).toHaveCount(0)
  }
  await expect(row(page, /^Ticket types General admission · Free$/)).toBeVisible()
  await expect(ready(page)).toHaveCount(0)
  await expect(review(page)).toHaveCount(0)
  await shot('ended')
})

test('staff see a Draft’s setup, open its sections read-only and cannot publish', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addMember(owner, org, await signInPage(page, 'Sam Staff'), 'staff')
  const shot = screenshots(page)
  const notice = page.getByText('Only owners and admins can change this Event.')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  for (const { name, path, shows } of [
    { name: /^Details /, path: 'details', shows: notice },
    { name: /^Media /, path: 'media', shows: notice },
    { name: /^Speakers /, path: 'speakers', shows: notice },
    { name: /^Agenda /, path: 'agenda', shows: notice },
    { name: /^Ticket types /, path: 'tickets', shows: page.getByText('0 taken') },
  ]) {
    await row(page, name).click()
    await expect(page).toHaveURL(new RegExp(`/${path}$`))
    await expect(shows).toBeVisible()
    await expect(main(page).getByRole('button')).toHaveCount(0)
    await page.goBack()
    await expect(row(page, name)).toBeVisible()
  }
  await expect(main(page).getByRole('button')).toHaveCount(0)
  await expect(ready(page)).toHaveCount(0)
  await shot('staff')
})
