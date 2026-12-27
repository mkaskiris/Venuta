import type { APIRequestContext } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import {
  cancelEvent,
  createEvent,
  createOrg,
  editEvent,
  newEmail,
  publishEvent,
  registerAsSold,
  setEventImage,
  signedInPerson,
} from './arrange'
import { expect, test } from './fixtures'
import { quadrants } from './image-picker'
import { fitsViewport, layoutShots } from './layout'
import { openEmailTo } from './mailpit'
import { screenshots } from './shots'

// The emails as Mailpit renders them; what Gmail or Outlook change needs real sending.

/** Northwind Events' Published Event, with `guest` holding a ticket sold at `priceCents`. */
async function eventWithGuest(request: APIRequestContext, priceCents: number) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Events' })
  const slug = await createEvent(owner, org, {
    title: 'Athens Product Night',
    startsAt: '2099-05-08T19:00',
    endsAt: '2099-05-08T23:00',
    location: { kind: 'in_person', venueName: 'Technopolis', address: 'Pireos 100, Athens' },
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
  const image = page.locator('img')
  await expect
    .poll(() => image.evaluate((img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0)))
    .toBeGreaterThan(0)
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
