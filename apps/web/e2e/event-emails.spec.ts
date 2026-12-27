import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import {
  addPresetQuestion,
  cancelEvent,
  closeDetails,
  createEvent,
  createOrg,
  editEvent,
  newEmail,
  publishEvent,
  register,
  registerAsSold,
  setEventImage,
  signedInPerson,
} from './arrange'
import { expect, test } from './fixtures'
import { quadrants } from './image-picker'
import { fitsViewport, layoutShots } from './layout'
import { openEmailTo } from './mailpit'
import { scan } from './scan'
import { screenshots } from './shots'

// The emails as Mailpit renders them; what Gmail or Outlook change needs real sending.

const productNight = {
  title: 'Athens Product Night',
  startsAt: '2099-05-08T19:00',
  endsAt: '2099-05-08T23:00',
  location: { kind: 'in_person', venueName: 'Technopolis', address: 'Pireos 100, Athens' },
} as const

const designHour = {
  ...productNight,
  title: 'Remote Design Hour',
  // Among the widest dates a ticket shows.
  startsAt: '2099-03-25T19:00',
  endsAt: '2099-03-25T20:00',
  location: { kind: 'online', url: 'https://meet.example.com/design-hour' },
} as const

/** Northwind Events' Draft `event`, with its owner. */
async function northwindEvent(
  request: APIRequestContext,
  event: Parameters<typeof createEvent>[2],
  name = 'Northwind Events',
) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name })
  return { owner, org, slug: await createEvent(owner, org, event) }
}

async function coverLoaded(page: Page) {
  await expect
    .poll(() =>
      page
        .locator('img[alt=""]')
        .evaluate((img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0)),
    )
    .toBeGreaterThan(0)
}

/** Northwind Events' Published Event, with `guest` holding a ticket sold at `priceCents`. */
async function eventWithGuest(request: APIRequestContext, priceCents: number) {
  const { owner, org, slug } = await northwindEvent(request, {
    ...productNight,
    namedTickets: true,
  })
  await publishEvent(owner, org, slug)
  const guest = newEmail()
  await registerAsSold(
    owner,
    slug,
    { status: 'active', priceCents },
    { name: 'Eleni Markou', email: guest },
  )
  return { owner, org, slug, guest }
}

test('the confirmation of an Order shows the cover, the ticket in its look and a code that scans', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await northwindEvent(request, { ...productNight, look: 'gold' })
  await setEventImage(owner, org, slug, 'cover', await quadrants(page, undefined, [1280, 720]))
  await publishEvent(owner, org, slug)
  const buyer = await signedInPerson(request, 'Eleni Markou')
  await register(buyer, slug)
  const [ticket] = await buyer.rpc<{ checkInToken: string }[]>('event/ticketCodes', {
    code: shortCodeOf(slug),
  })

  await openEmailTo(page, buyer.email, "You're going to Athens Product Night")
  await coverLoaded(page)
  await layoutShots(page, screenshots(page), 'confirmation')
  await expect(page.locator('.ticket > tbody > tr > td')).toHaveCSS(
    'background-color',
    'rgb(241, 182, 56)',
  )
  await expect(page.locator('.ticket')).toContainText('Eleni Markou')
  expect(await scan(page.getByAltText(/^QR code for ticket 1/))).toBe(ticket?.checkInToken)
  await expect(page.getByRole('link')).toHaveText(['Get directions', 'View your ticket', /@/])
})

test('the email to someone given a ticket says who got it and has the Org’s questions', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await northwindEvent(request, {
    ...productNight,
    namedTickets: true,
  })
  await setEventImage(owner, org, slug, 'cover', await quadrants(page, undefined, [1280, 720]))
  await addPresetQuestion(owner, org, slug, 'dietary')
  await closeDetails(owner, org, slug, 5)
  await publishEvent(owner, org, slug)
  const guest = newEmail()
  await register(await signedInPerson(request, 'Eleni Markou'), slug, [
    { name: 'Nikos Pappas', email: guest },
  ])

  await openEmailTo(page, guest, 'Eleni Markou got you a ticket for Athens Product Night')
  await coverLoaded(page)
  await layoutShots(page, screenshots(page), 'given-ticket')
  await expect(page.getByText('Eleni Markou got it for you.')).toBeVisible()
  await expect(page.getByText('Northwind Events has questions for you')).toBeVisible()
  await expect(page.getByText('Answer by the end of Sunday 3 May.')).toBeVisible()
  await expect(page.getByRole('link')).toHaveText([
    'Get directions',
    'Answer the questions',
    'Sign in with this email address',
    /@/,
  ])
})

test('the confirmation for an online Event has the join link as its main button', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await northwindEvent(request, { ...designHour, look: 'violet' })
  await publishEvent(owner, org, slug)
  const buyer = await signedInPerson(request, 'Eleni Markou')
  await register(buyer, slug)

  await openEmailTo(page, buyer.email, "You're going to Remote Design Hour")
  await layoutShots(page, screenshots(page), 'online')
  await page.setViewportSize({ width: 320, height: 844 })
  await fitsViewport(page)
  await expect(page.locator('img')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Join online' })).toHaveAttribute(
    'href',
    designHour.location.url,
  )
})

test('the email with a new code shows the ticket again', async ({ page, request }) => {
  const { owner, org, slug } = await northwindEvent(request, {
    ...productNight,
    namedTickets: true,
  })
  await publishEvent(owner, org, slug)
  const email = newEmail()
  await register(owner, slug, [{ name: 'Nikos Pappas', email }])
  // Signing in with the address claims the ticket, which gives it a new code.
  await signedInPerson(request, 'Nikos Pappas', undefined, email)

  await openEmailTo(page, email, 'Your new ticket code for Athens Product Night')
  await layoutShots(page, screenshots(page), 'new-code')
  await expect(page.locator('.ticket')).toContainText('Nikos Pappas')
  await expect(page.getByRole('link')).toHaveText(['Get directions', 'View your ticket', /@/])
})

test('a ticket email fits the narrowest phone with the longest names', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await northwindEvent(
    request,
    { ...productNight, title: 'T'.repeat(120), namedTickets: true },
    'O'.repeat(100),
  )
  await publishEvent(owner, org, slug)
  const guest = newEmail()
  await register(owner, slug, [{ name: 'N'.repeat(100), email: guest }])

  await openEmailTo(page, guest, 'got you a ticket for')
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await fitsViewport(page)
    const ticket = await page.locator('.ticket').boundingBox()
    expect(ticket?.width).toBeLessThanOrEqual(280)
  }
  await screenshots(page)('longest-names')
})

test('the email about a moved Event shows its cover, and the new time and place before the old', async ({
  page,
  request,
}) => {
  const { owner, org, slug, guest } = await eventWithGuest(request, 0)
  const cover = await quadrants(page, undefined, [1280, 720])
  await setEventImage(owner, org, slug, 'cover', cover)
  await editEvent(owner, org, slug, {
    title: 'Athens Product Night',
    startsAt: '2099-05-09T18:00',
    endsAt: '2099-05-09T22:00',
    location: { kind: 'in_person', venueName: 'Romantso', address: 'Anaxagora 3, Athens' },
  })

  await openEmailTo(page, guest, 'New time and place for Athens Product Night')
  await coverLoaded(page)
  await layoutShots(page, screenshots(page), 'moved')
  await expect(page.getByRole('link')).toHaveText(['Get directions', 'View your ticket', /@/])
  await expect(page.getByText('Was: Friday 8 May 2099, 19:00 – 23:00')).toBeVisible()
  await expect(page.getByText('Was: Technopolis, Pireos 100, Athens')).toBeVisible()
})

test('the email about an Event moved online fits a phone with the longest names and link', async ({
  page,
  request,
}) => {
  const { owner, org, slug, guest } = await eventWithGuest(request, 0)
  await editEvent(owner, org, slug, {
    title: 'T'.repeat(120),
    location: { kind: 'online', url: `https://meet.example.com/${'a'.repeat(300)}` },
  })

  await openEmailTo(page, guest, 'New time and place for')
  await page.setViewportSize({ width: 320, height: 844 })
  await fitsViewport(page)
  await expect(page.locator('img')).toHaveCount(0)
})

test('the email about a cancelled Event names the Org and who refunds, with no button', async ({
  page,
  request,
}) => {
  const { owner, org, slug, guest } = await eventWithGuest(request, 4500)
  await cancelEvent(owner, org, slug)

  await openEmailTo(page, guest, 'Athens Product Night is cancelled')
  await layoutShots(page, screenshots(page), 'event-cancelled')
  await expect(page.getByRole('link')).toHaveText([/@/, /@/])
  await expect(page.getByText('Northwind Events handles refunds.')).toBeVisible()
})

test('the email about a ticket the Org cancelled links to the Event page', async ({
  page,
  request,
}) => {
  const { owner, org, slug, guest } = await eventWithGuest(request, 4500)
  const target = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { items } = await owner.rpc<{ items: { id: string }[] }>('event/listRegistrations', target)
  await owner.rpc('event/cancelAttendeeRegistration', { ...target, registrationId: items[0]?.id })

  await openEmailTo(page, guest, 'Your ticket for Athens Product Night was cancelled')
  await layoutShots(page, screenshots(page), 'ticket-cancelled')
  await expect(page.getByRole('link', { name: 'the event page' })).toHaveAttribute(
    'href',
    new RegExp(`/events/${slug}$`),
  )
  await expect(page.getByText('Northwind Events handles refunds.')).toBeVisible()
})
