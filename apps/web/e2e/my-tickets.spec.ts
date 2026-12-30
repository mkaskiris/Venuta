import { readFile } from 'node:fs/promises'
import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  type ApiPerson,
  addPresetQuestion,
  arrangePendingCheckout,
  buyUnconfirmed,
  cancelEvent,
  cancelTicket,
  checkIn,
  createEvent,
  createOrg,
  endEvent,
  eventWithFreeTicketTypes,
  newEmail,
  password,
  personWithPassword,
  publishEvent,
  publishedEvent,
  recordPayment,
  recordRefund,
  register,
  registerAsSold,
  setSales,
  signedInPerson,
  signInPage,
  supportEmail,
} from './arrange'
import { oneMore } from './buying'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { fitsViewport, layoutShots, settled } from './layout'
import { codeFor, emailTo, linkInEmailTo, messagesTo, ticketsLink } from './mailpit'
import { scan } from './scan'
import { gotoHydrated, reloadHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'
import { drag, qrCode, stack, swipe } from './stack'

test('a visitor chooses to use a password and returns to empty My tickets', async ({
  page,
  request,
}) => {
  const person = await personWithPassword(request, 'Ada King')
  await setOwnClientIp(page)
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  const usePassword = page.getByRole('button', { name: 'Use a password' })
  await expect(usePassword).toBeVisible()
  await expect(page.getByLabel('Password')).toHaveCount(0)
  await shot('sign-in')
  await reloadHydrated(page)
  await usePassword.click()
  await expect(page.getByLabel('Password')).toBeVisible()
  await shot('use-password')
  await signIn(page, person.email, password)
  await expect(page).toHaveURL('/my-tickets')
  await expect(page.getByText('No upcoming tickets.')).toBeVisible()
  await shot('empty')
  await page.getByRole('link', { name: 'Collection' }).click()
  await expect(
    page.getByText('Your ticket for each Event joins your collection here once the Event ends.'),
  ).toBeVisible()
  await shot('empty-collection')
  await expect(page.getByText('No upcoming tickets.')).toHaveCount(0)
})

const collection = (page: Page) => page.getByRole('region', { name: 'Collection' })
const otherPast = (page: Page) => page.getByRole('region', { name: 'Other past Orders' })
const openTicket = (page: Page) => page.getByRole('dialog')
const stamp = (page: Page) => openTicket(page).getByText('I was there')
/** The large ticket, which a press turns over. */
const largeTicket = (page: Page) => openTicket(page).getByRole('radio')

/** Two ended Events of `person`: one in person where they checked in, then one online. */
async function twoPast(person: ApiPerson, request: APIRequestContext) {
  const dinner = await publishedEvent(request, { title: 'Founders Dinner', namedTickets: true })
  await register(person, dinner, [{ name: 'Ada King', email: person.email }])
  await checkIn(person.email)
  const webinar = await publishedEvent(request, {
    title: 'Pricing in a Downturn',
    look: 'gold',
    location: { kind: 'online', url: 'https://meet.example.com/rooms/pricing-in-a-downturn-2025' },
  })
  await register(person, webinar)
  await endEvent(dinner, '2025-03-10')
  await endEvent(webinar, '2025-06-10')
  return { dinner, webinar }
}

test('the collection has a ticket of each past Event, which turns over to its stamp', {
  tag: '@motion',
}, async ({ page, request }) => {
  await twoPast(await signInPage(page, 'Ada King'), request)
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(page.getByText('No upcoming tickets.')).toBeVisible()
  await expect(page.getByText('Founders Dinner')).toHaveCount(0)
  await page.getByRole('link', { name: 'Collection' }).click()
  await expect(page.getByRole('link', { name: 'Collection' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(collection(page).getByRole('listitem')).toHaveText([
    /Pricing in a Downturn/,
    /Founders Dinner/,
  ])
  const looks = collection(page).locator('[data-slot=ticket]')
  await expect(looks.nth(0)).toHaveAttribute('data-look', 'gold')
  await expect(looks.nth(1)).toHaveAttribute('data-look', 'aurora')
  await expect(otherPast(page)).toHaveCount(0)
  await shot('collection')

  for (const title of ['Pricing in a Downturn', 'Founders Dinner']) {
    await collection(page).getByRole('link', { name: title }).click()
    await expect(openTicket(page)).toHaveAccessibleName(title)
    await expect(openTicket(page).getByRole('region', { name: 'Tickets' })).toBeVisible()
    await settled(page)
    await fitsViewport(page)
    await expect(directions(page)).toHaveCount(0)
    await expect(addToCalendar(page)).toHaveCount(0)
    await shot('large')
    const { x, y } = await boxOf(largeTicket(page))
    await page.mouse.click(x + 100, y + 200)
    await settled(page)
    await expect(stamp(page)).toBeVisible()
    const back = openTicket(page).locator('[data-slot=ticket-back]')
    await expect(back).toContainText(title)
    await expect(back).toContainText('Ada King')
    await expect(page.getByRole('img', { name: /QR code/ })).toHaveCount(0)
    await shot('stamp')
    await page.mouse.click(x + 100, y + 200)
    await expect(back.locator('..')).toHaveAttribute('aria-hidden', 'true')
    await page.keyboard.press('Escape')
    await expect(openTicket(page)).toHaveCount(0)
  }
  await expect(page).toHaveURL('/my-tickets?tab=past')
})

test('an emailed link to an ended Event opens its ticket over the collection, and Back closes one', async ({
  page,
  request,
}) => {
  const { dinner } = await twoPast(await signInPage(page, 'Ada King'), request)
  const shot = screenshots(page)
  await gotoHydrated(page, `/my-tickets?event=${dinner}`)
  await expect(openTicket(page)).toHaveAccessibleName('Founders Dinner')
  await shot('linked')
  await openTicket(page).getByRole('button', { name: 'Close' }).click()
  await expect(collection(page).getByRole('listitem')).toHaveCount(2)
  await collection(page).getByRole('link', { name: 'Pricing in a Downturn' }).click()
  await expect(openTicket(page)).toHaveAccessibleName('Pricing in a Downturn')
  await page.goBack()
  await expect(openTicket(page)).toHaveCount(0)
  await expect(collection(page).getByRole('listitem')).toHaveCount(2)
})

test('a Buyer reaches the Event page and their invoice from the large ticket', async ({
  page,
  request,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const slug = await publishedEvent(request, { title: 'Founders Dinner' })
  await registerAsSold(buyer, slug, { status: 'active', priceCents: 6000 })
  await recordPayment(buyer, {
    accountId: 'acct_e2e',
    paymentId: `pi_${crypto.randomUUID()}`,
    invoiceId: `in_${crypto.randomUUID()}`,
    amountCents: 6000,
  })
  await endEvent(slug)
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets?tab=past')
  await collection(page).getByRole('link', { name: 'Founders Dinner' }).click()
  await expect(openTicket(page).getByText('€60.00 · Paid')).toBeVisible()
  await expect(openTicket(page).getByRole('link', { name: 'View invoice' })).toHaveAttribute(
    'href',
    /\/registrations\/.+\/invoice/,
  )
  await shot('invoice')
  await openTicket(page).getByRole('link', { name: 'View the Event' }).click()
  await expect(page).toHaveURL(`/events/${slug}`)
})

test('cancelled tickets, Cancelled Events and Orders for others are listed below the collection', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const person = await signInPage(page, 'Ada King')
  const published = async (title: string, namedTickets = false) => {
    const slug = await createEvent(owner, org, { title, namedTickets })
    await publishEvent(owner, org, slug)
    return slug
  }
  const forOthers = await published('Tech Summit', true)
  await registerAsSold(
    person,
    forOthers,
    { status: 'active', priceCents: 12100 },
    { name: 'Grace Hopper', email: newEmail() },
  )
  const ticketCancelled = await published('Design Assembly')
  await register(person, ticketCancelled)
  await cancelTicket(person, ticketCancelled)
  const cancelled = await published('Winter Gala')
  await registerAsSold(person, cancelled, { status: 'active', priceCents: 6000 })
  for (const [slug, amountCents] of [
    [forOthers, 12100],
    [cancelled, 6000],
  ] as const) {
    await recordPayment(
      person,
      {
        accountId: 'acct_e2e',
        paymentId: `pi_${crypto.randomUUID()}`,
        invoiceId: `in_${crypto.randomUUID()}`,
        amountCents,
      },
      slug,
    )
  }
  await cancelEvent(owner, org, cancelled)
  const kept = await published('Founders Dinner')
  await register(person, kept)
  for (const slug of [forOthers, ticketCancelled, cancelled, kept]) await endEvent(slug)

  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets?tab=past')
  await expect(collection(page).getByRole('listitem')).toHaveText([/Founders Dinner/])
  const rows = otherPast(page).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'Tech Summit' })).toContainText('Tickets for others')
  await expect(rows.filter({ hasText: 'Design Assembly' })).toContainText('Ticket cancelled')
  await expect(rows.filter({ hasText: 'Winter Gala' })).toContainText('Cancelled')
  await otherPast(page).scrollIntoViewIfNeeded()
  await shot('listed')

  await rows.getByRole('link', { name: 'Tech Summit' }).click()
  await expect(openTicket(page).getByRole('link', { name: 'View invoice' })).toBeVisible()
  await expect(openTicket(page).getByRole('region', { name: 'Tickets' })).toContainText(
    'Grace Hopper',
  )
  await expect(openTicket(page).getByRole('button', { name: 'Turn it over' })).toHaveCount(0)
  await expect(stamp(page)).toHaveCount(0)
  await shot('invoice')
  await page.keyboard.press('Escape')

  await rows.getByRole('link', { name: 'Winter Gala' }).click()
  await expect(openTicket(page)).toHaveAccessibleName('Winter Gala')
  await expect(openTicket(page).getByRole('link', { name: 'View invoice' })).toBeVisible()
  await shot('cancelled-invoice')
})

test('a Buyer sees how much of a cancelled Event was refunded, before and after it ends', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const buyer = await signInPage(page, 'Ada King')
  const slug = await createEvent(owner, org, { title: 'Winter Gala' })
  await publishEvent(owner, org, slug)
  await registerAsSold(buyer, slug, { status: 'active', priceCents: 12100 })
  await recordPayment(buyer, {
    accountId: 'acct_e2e',
    paymentId: `pi_${crypto.randomUUID()}`,
    amountCents: 12100,
  })
  await cancelEvent(owner, org, slug)
  await recordRefund(buyer, slug, 5000)
  const shot = screenshots(page)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  const order = page.getByText('€121.00 ·')
  await expect(order).toHaveText('€121.00 · Partly refunded (€50.00)')
  await order.scrollIntoViewIfNeeded()
  await shot('partly-refunded')

  await recordRefund(buyer, slug, 7100)
  await reloadHydrated(page)
  await expect(order).toHaveText('€121.00 · Refunded')
  await order.scrollIntoViewIfNeeded()
  await shot('refunded')

  await endEvent(slug)
  await gotoHydrated(page, `/my-tickets?event=${slug}&tab=past`)
  await expect(openTicket(page).getByText('€121.00 ·')).toHaveText('€121.00 · Refunded')
  await openTicket(page).getByText('€121.00 ·').scrollIntoViewIfNeeded()
  await shot('refunded-past')
})

test('a collection longer than a page loads more on request', async ({ page, request }) => {
  const person = await signInPage(page, 'Ada King')
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  // A few at a time, so the server keeps up with the other tests.
  for (let day = 1; day <= 21; day += 7) {
    await Promise.all(
      [0, 1, 2, 3, 4, 5, 6].map(async (more) => {
        const slug = await createEvent(owner, org, { title: `Day ${day + more}` })
        await publishEvent(owner, org, slug)
        await register(person, slug)
        await endEvent(slug, `2025-05-${String(day + more).padStart(2, '0')}`)
      }),
    )
  }
  const cancelled = await publishedEvent(request, { title: 'Cancelled Meetup' })
  await register(person, cancelled)
  await cancelTicket(person, cancelled)
  await endEvent(cancelled)
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets?tab=past')
  await expect(page.getByRole('heading', { name: 'Other past Orders' })).toBeVisible()
  const tickets = collection(page).getByRole('listitem')
  await expect(tickets).toHaveCount(20)
  await expect(tickets.first()).toContainText('Day 21')
  await page.getByRole('button', { name: 'Load more' }).press('Enter')
  await expect(tickets).toHaveCount(21)
  await expect(tickets.last()).toContainText('Day 1')
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0)
  // Not the heading of the next section.
  await expect(page.getByRole('heading', { name: 'My tickets' })).toBeFocused()
  await tickets.last().scrollIntoViewIfNeeded()
  await shot('loaded')
})

test('a Buyer finds tickets for others and their invoice without being registered', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit', namedTickets: true })
  const buyer = await signInPage(page, 'Ada King')
  await registerAsSold(
    buyer,
    slug,
    { status: 'active', priceCents: 12100 },
    { name: 'Grace Hopper', email: newEmail() },
  )
  await recordPayment(buyer, {
    accountId: 'acct_e2e',
    paymentId: `pi_${crypto.randomUUID()}`,
    invoiceId: `in_${crypto.randomUUID()}`,
    amountCents: 12100,
  })
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  await expect(page.getByText('Tickets for others')).toBeVisible()
  await shot('home')
  await page.getByRole('link', { name: 'See tickets' }).click()
  await expect(page.getByRole('region', { name: 'Tickets' })).toContainText('Grace Hopper')
  await expect(page.getByText('€121.00 · Paid')).toBeVisible()
  await expect(page.getByText("Refunds are at the organizer's discretion.")).toBeVisible()
  await expect(page.getByRole('link', { name: supportEmail })).toHaveAttribute(
    'href',
    `mailto:${supportEmail}`,
  )
  const invoice = page.getByRole('link', { name: 'View invoice' })
  await expect(invoice).toHaveAttribute('href', /\/registrations\/.+\/invoice/)
  await invoice.scrollIntoViewIfNeeded()
  await shot('invoice')
  await page.getByRole('link', { name: 'View the Event' }).click()
  const tickets = page.getByRole('link', { name: 'View your tickets' })
  await expect(tickets).toHaveAttribute('href', `/my-tickets?event=${slug}`)
  await expect(page.getByText("You're registered")).toHaveCount(0)
})

test('opening My tickets claims a newly named ticket and emails one replacement code', async ({
  page,
  request,
}) => {
  const buyer = await signedInPerson(request, 'Buyer')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  const { email } = await signInPage(page, 'Grace Hopper')
  await register(buyer, slug, [{ name: 'Grace Hopper', email }])
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Tickets' })).toContainText('Your ticket')
  await shot('claimed')
  const subject = 'Your new ticket code for Tech Summit'
  expect((await emailTo(email, subject)).Inline).toMatchObject([{ ContentType: 'image/png' }])
  expect(await messagesTo(email, subject)).toHaveLength(1)
})

test('a pending payment shows on its ticket, with a way to finish paying', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  const buyer = await signInPage(page, 'Ada King')
  await arrangePendingCheckout(buyer, slug, 12100)
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(page.locator('[data-position="0"]').getByText('Unpaid')).toBeVisible()
  await expect(page.getByText('You have a payment in progress for this Event.')).toBeVisible()
  await expect(page.getByRole('button', { name: /QR code/ })).toHaveCount(0)
  await shot('pending')
  await page.getByText('Questions?').scrollIntoViewIfNeeded()
  await shot('questions')
  await expect(page.getByRole('link', { name: supportEmail })).toBeVisible()
  await page.getByRole('link', { name: 'Finish paying' }).click()
  await expect(page).toHaveURL(`/events/${slug}`)
  await expect(page.getByRole('button', { name: 'Pay again' })).toBeVisible()
  await shot('pay-again')
})

test('cancelled tickets and Cancelled Events are listed below the stack, without a QR code', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const attendee = await signInPage(page, 'Ada King')
  const slugs: string[] = []
  for (const title of ['Tech Summit', 'Design Assembly', 'Winter Gala']) {
    const slug = await createEvent(owner, org, { title })
    await publishEvent(owner, org, slug)
    await register(attendee, slug)
    slugs.push(slug)
  }
  const [cancelled = '', ticketCancelled = ''] = slugs
  await cancelEvent(owner, org, cancelled)
  await cancelTicket(attendee, ticketCancelled)
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(stack(page).getByRole('radio')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Winter Gala' })).toBeVisible()
  const list = page.getByRole('region', { name: 'Cancelled' })
  await expect(list.getByRole('listitem').filter({ hasText: 'Tech Summit' })).toContainText(
    'Cancelled',
  )
  await expect(list.getByRole('listitem').filter({ hasText: 'Design Assembly' })).toContainText(
    'Ticket cancelled',
  )
  await list.scrollIntoViewIfNeeded()
  await shot('listed')

  await list.getByRole('link', { name: 'Tech Summit' }).click()
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await expect(stack(page).getByText('Cancelled')).toBeVisible()
  await expect(page.getByRole('link', { name: supportEmail })).toBeVisible()
  const tickets = page.getByRole('region', { name: 'Tickets' })
  await expect(tickets).toContainText('Ticket cancelled')
  await expect(tickets.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /QR code/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /^Winter Gala/ })).toBeVisible()
  await expect(directions(page)).toHaveCount(0)
  await expect(addToCalendar(page)).toHaveCount(0)
  await shot('cancelled-event')

  await list.getByRole('link', { name: 'Design Assembly' }).click()
  await expect(page.getByRole('heading', { name: 'Design Assembly' })).toBeVisible()
  await expect(tickets).toContainText('Ticket cancelled')
  await expect(directions(page)).toHaveCount(0)
  await expect(addToCalendar(page)).toHaveCount(0)
  await shot('cancelled-ticket')
})

const directions = (page: Page) => page.getByRole('link', { name: 'Directions' })
const addToCalendar = (page: Page) => page.getByRole('link', { name: 'Add to calendar' })

test('Directions opens a map of the venue, and Add to calendar downloads the Event', async ({
  page,
  request,
  context,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await register(await signInPage(page, 'Ada King'), slug)
  const mapRequests: string[] = []
  // Answered here, so the test never reaches Google.
  await context.route(/google/, (route) => {
    mapRequests.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: '<h1>Map</h1>' })
  })
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(page.getByRole('button', { name: 'Show QR code' }).first()).toBeEnabled()
  await expect(directions(page)).toBeVisible()
  await shot('details')

  const downloading = page.waitForEvent('download')
  await addToCalendar(page).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe(`${slug}.ics`)
  const file = (await readFile(await download.path(), 'utf8')).replaceAll('\r\n ', '')
  expect(file).toContain('SUMMARY:Tech Summit')
  expect(file).toContain('DTSTART:20990520T060000Z')
  expect(file).toContain('LOCATION:Megaron\\, Vasilissis Sofias\\, Athens')
  expect(file).toContain(`/my-tickets?event=${slug}`)

  expect(mapRequests).toEqual([])
  const opening = page.waitForEvent('popup')
  await directions(page).click()
  const map = await opening
  await expect(map.getByRole('heading', { name: 'Map' })).toBeVisible()
  const { hostname, searchParams } = new URL(map.url())
  expect(hostname).toBe('www.google.com')
  expect(searchParams.get('query')).toBe('Megaron, Vasilissis Sofias, Athens')
  await expect(page).toHaveURL('/my-tickets')
})

test('an online Event has no Directions, and its calendar file has the join link', async ({
  page,
  request,
}) => {
  const url = 'https://meet.example.com/summit'
  const slug = await publishedEvent(request, {
    title: 'Tech Summit',
    location: { kind: 'online', url },
  })
  await register(await signInPage(page, 'Ada King'), slug)
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(page.getByRole('link', { name: url })).toBeVisible()
  await expect(directions(page)).toHaveCount(0)
  await shot('online')
  const downloading = page.waitForEvent('download')
  await addToCalendar(page).click()
  const file = await readFile(await (await downloading).path(), 'utf8')
  expect(file).toContain(`LOCATION:${url}`)
})

/** Three upcoming Events of one Org, not registered in date order, each with one ticket of `person`. */
async function threeUpcoming(person: ApiPerson, request: APIRequestContext) {
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slugs: Record<string, string> = {}
  for (const [title, day] of [
    ['Winter Gala', '2099-12-20'],
    ['Tech Summit', '2099-05-20'],
    ['Design Assembly', '2099-09-20'],
  ] as const) {
    const slug = await createEvent(owner, org, {
      title,
      startsAt: `${day}T10:30`,
      endsAt: `${day}T17:00`,
      timeZone: 'Australia/Adelaide',
    })
    await publishEvent(owner, org, slug)
    await register(person, slug)
    slugs[title] = slug
  }
  return slugs
}

/** The Event called `title` is in front of the stack, and the page is about it. */
async function expectFront(page: Page, title: string) {
  await expect(stack(page).getByRole('radio', { checked: true })).toHaveAccessibleName(
    new RegExp(`^${title}, `),
  )
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible()
}

test('the stack has upcoming tickets, soonest first, and every way to move between them works', {
  tag: '@motion',
}, async ({ page, request }) => {
  await threeUpcoming(await signInPage(page, 'Ada King'), request)
  const codeCalls: string[] = []
  page.on('request', (call) => {
    if (call.url().includes('ticketCodes')) codeCalls.push(call.url())
  })
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expectFront(page, 'Tech Summit')
  await expect(page.getByText('1 of 3')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show QR code', exact: true })).toBeEnabled()
  expect(codeCalls).toHaveLength(1)
  await expect(page.getByText(/May 20, 2099.*10:30 AM GMT\+9:30/).first()).toBeVisible()
  await expect(page.getByText('Megaron')).toBeVisible()
  await shot('soonest')

  await drag(page, 'left')
  await expectFront(page, 'Design Assembly')
  await settled(page)
  await expect(qrCode(page)).toHaveCount(0)
  await shot('swiped')

  await stack(page).getByRole('radio', { checked: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expectFront(page, 'Winter Gala')
  await expect(qrCode(page)).toHaveCount(0)
  await settled(page)

  await page.locator('main button[tabindex="-1"]').first().click()
  await expectFront(page, 'Tech Summit')
  await settled(page)

  const also = page.getByRole('region', { name: 'Also coming up' })
  await expect(also.getByRole('listitem')).toHaveText([/^Design Assembly/, /^Winter Gala/])
  await also.getByRole('link', { name: /^Winter Gala/ }).click()
  await expectFront(page, 'Winter Gala')
  await settled(page)
  await shot('also-coming-up')
  await reloadHydrated(page)
  await expectFront(page, 'Winter Gala')
})

test('pressing the ticket turns it over to a QR code to scan, and back', {
  tag: '@motion',
}, async ({ page, request }) => {
  const person = await signInPage(page, 'Ada King')
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await register(person, slug)
  const [seat] = await person.rpc<{ checkInToken: string }[]>('event/ticketCodes', {
    code: shortCodeOf(slug),
  })
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  const button = page.getByRole('button', { name: 'Show QR code', exact: true })
  await expect(button).toBeEnabled()
  await expect(qrCode(page)).toHaveCount(0)
  await shot('front')
  const press = async () => {
    const { x, y } = await boxOf(stack(page))
    await page.mouse.click(x + 100, y + 200)
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await press()
    await expect(qrCode(page)).toBeVisible()
    await settled(page)
    expect(await scan(qrCode(page))).toBe(seat?.checkInToken)
    // As a scanner sees it: what the screen really shows, not the image's source.
    expect(await scanScreen(page)).toBe(seat?.checkInToken)
    expect((await boxOf(qrCode(page))).width).toBeGreaterThanOrEqual(190)
    await expect(page.getByRole('button', { name: 'Show ticket' })).toBeVisible()
    await shot(`code-${colorScheme}`)
    await press()
    await expect(qrCode(page)).toHaveCount(0)
    await expect(button).toBeVisible()
    await settled(page)
  }
  await button.click()
  await expect(qrCode(page)).toBeVisible()
  // The keyboard's press on the ticket itself.
  await stack(page).getByRole('radio', { checked: true }).press('Space')
  await expect(qrCode(page)).toHaveCount(0)
})

/** Reads the QR code out of a picture of the stack on the screen. */
async function scanScreen(page: Page) {
  const picture = await stack(page).screenshot({ scale: 'css' })
  await page.evaluate(
    (source) => {
      const image = Object.assign(new Image(), { src: source, id: 'screen' })
      document.body.append(image)
    },
    `data:image/png;base64,${picture.toString('base64')}`,
  )
  const code = await scan(page.locator('#screen'))
  await page.locator('#screen').evaluate((image) => image.remove())
  return code
}

test('an Order lists each ticket, and pressing one shows its own QR code', async ({
  page,
  request,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP'], namedTickets: true })
  const code = shortCodeOf(slug)
  const { event } = await buyer.rpc<{
    event: { startsAt: string; endsAt: string; ticketTypes: { id: string; name: string }[] }
  }>('event/getPublished', { code })
  const claimant = await signedInPerson(request, 'Lin Chen')
  const order = [
    [{ name: 'Ada King', email: buyer.email }],
    [
      { name: 'Grace Hopper', email: newEmail() },
      { name: 'Lin Chen', email: claimant.email },
    ],
  ]
  await buyer.rpc('event/register', {
    times: { startsAt: event.startsAt, endsAt: event.endsAt },
    code,
    tickets: event.ticketTypes.map(({ id }, index) => ({
      ticketTypeId: id,
      admits: { kind: 'event' },
      quantity: order[index]?.length,
      attendees: order[index],
    })),
  })
  // Opening their tickets claims it.
  await claimant.rpc('event/getTickets', { code })
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  const rows = page.getByRole('region', { name: 'Tickets' }).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText(/Your ticket.*General admission/)
  await expect(rows.filter({ hasText: 'Grace Hopper' })).toContainText('VIP')
  const claimed = rows.filter({ hasText: 'Lin Chen' })
  await expect(claimed).toContainText("Only Lin Chen can show this ticket's QR code.")
  await expect(claimed.getByRole('button')).toHaveCount(1) // Only Cancel, as today.
  await expect(page.getByText('3 tickets', { exact: true })).toBeVisible()
  await shot('order')

  const grace = rows.filter({ hasText: 'Grace Hopper' }).getByRole('button', { name: /Show QR/ })
  await grace.click()
  await expect(grace).toHaveAttribute('aria-pressed', 'true')
  await expect(qrCode(page)).toHaveAccessibleName(/VIP, Grace Hopper$/)
  await settled(page)
  const hers = await scan(qrCode(page))
  await shot('guest-code')
  // Turned over, a swipe goes through the codes and not the Events.
  await drag(page, 'left')
  await expect(qrCode(page)).toHaveAccessibleName(/General admission, Your ticket$/)
  expect(await scan(qrCode(page))).not.toBe(hers)
})

test('a Person adds a ticket from My tickets, and cancelling one of their own leaves the other', async ({
  page,
  request,
}) => {
  const person = await signInPage(page, 'Ada King')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const { id: questionId } = await addPresetQuestion(owner, org, slug, 'job_title')
  await publishEvent(owner, org, slug)
  await register(person, slug, 1, [{ questionId, text: 'Engineer' }])
  const shot = screenshots(page)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  const own = page
    .getByRole('region', { name: 'Tickets' })
    .getByRole('listitem')
    .filter({ hasText: 'Your ticket' })
  await expect(own).toHaveCount(1)
  await own.getByRole('button', { name: /^Edit/ }).click()
  await expect(own.getByLabel('Job title')).toHaveValue('Engineer')
  await own.getByRole('button', { name: 'Cancel', exact: true }).click()
  await checkIn(person.email)
  const add = page.getByRole('link', { name: 'Add tickets' })
  await expect(add).toBeVisible()
  await shot('add-tickets')
  await add.click()
  await expect(page).toHaveURL(`/events/${slug}`)
  await oneMore(page, 'General admission').click()
  await page.getByRole('checkbox', { name: 'This ticket is for me' }).check()
  await page.getByRole('button', { name: 'Continue · Free' }).click()
  await page.getByLabel('Job title', { exact: true }).fill('Speaker')
  await page.getByRole('button', { name: 'Get more tickets' }).click()
  await page.getByRole('link', { name: 'View your tickets' }).click()

  await expect(own).toHaveCount(2)
  await expect(own.nth(0)).toContainText('Checked in')
  await expect(own.nth(1)).not.toContainText('Checked in')
  await own.nth(1).getByRole('button', { name: /^Edit/ }).click()
  await expect(own.nth(1).getByLabel('Job title')).toHaveValue('Speaker')
  await shot('answers')
  await own.nth(1).getByRole('button', { name: 'Cancel', exact: true }).click()
  const codes = own.getByRole('button', { name: /Show QR/ })
  await codes.nth(0).click()
  await settled(page)
  const first = await scan(qrCode(page))
  await codes.nth(1).click()
  await settled(page)
  expect(await scan(qrCode(page))).not.toBe(first)
  await shot('both')

  await own
    .nth(1)
    .getByRole('button', { name: /^Cancel this/ })
    .click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel ticket' }).click()
  await expect(own.nth(1)).toContainText('Ticket cancelled')
  await expect(own.nth(1).getByRole('button')).toHaveCount(0)
  await expect(codes).toHaveCount(1)
  await codes.click()
  await settled(page)
  expect(await scan(qrCode(page))).toBe(first)
  await shot('one-cancelled')

  await setSales(slug, 'General admission', { salesEndAt: new Date('2026-01-01T00:00:00Z') })
  await reloadHydrated(page)
  await expect(own).toHaveCount(2)
  await expect(add).toHaveCount(0)
})

test('a guest named on two tickets as two people tells them apart, and cancels one by name', async ({
  page,
  request,
}) => {
  const buyer = await signedInPerson(request, 'Buyer')
  const slug = await publishedEvent(request, { title: 'Tech Summit', namedTickets: true })
  const { email } = await signInPage(page, 'Lin Chen')
  await register(buyer, slug, [
    { name: 'Lin Chen', email },
    { name: 'Grace Hopper', email },
  ])
  const shot = screenshots(page)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  const rows = page.getByRole('region', { name: 'Tickets' }).getByRole('listitem')
  const grace = rows.filter({ hasText: 'Your ticket · Grace Hopper' })
  await expect(rows.filter({ hasText: 'Your ticket · Lin Chen' })).toHaveCount(1)
  await grace.getByRole('button', { name: /Show QR/ }).click()
  await expect(qrCode(page)).toHaveAccessibleName(/Your ticket · Grace Hopper$/)
  await settled(page)
  await shot('two-names')
  await grace.getByRole('button', { name: /^Cancel this/ }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Your ticket · Grace Hopper')
  await settled(page)
  await shot('cancel-by-name')
  await dialog.getByRole('button', { name: 'Cancel ticket' }).click()
  await expect(grace).toContainText('Ticket cancelled')
  await expect(rows.filter({ hasText: 'Lin Chen' })).not.toContainText('Ticket cancelled')
})

test('tickets bought later get their QR codes once the payment is confirmed, beside those already there', async ({
  page,
  request,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const slug = await publishedEvent(request, { title: 'Tech Summit', namedTickets: true })
  const grace = { name: 'Grace Hopper', email: newEmail() }
  await registerAsSold(buyer, slug, { status: 'active', priceCents: 12100 }, grace)
  const lin = { name: 'Lin Chen', email: newEmail() }
  const { orderId, confirm } = await buyUnconfirmed(buyer, slug, lin, 12100)
  let codeCalls = 0
  let answer = () => {}
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  await page.route('**/event/ticketCodes*', async (route) => {
    codeCalls++
    if (codeCalls > 1) await held
    await route.continue()
  })
  const shot = screenshots(page)
  await gotoHydrated(page, `/my-tickets?event=${slug}&orderId=${orderId}`)
  const rows = page.getByRole('region', { name: 'Tickets' }).getByRole('listitem')
  const codeOf = (name: string) =>
    rows.filter({ hasText: name }).getByRole('button', { name: /Show QR/ })
  await codeOf('Grace Hopper').click()
  await expect(qrCode(page)).toHaveAccessibleName(/Grace Hopper$/)
  await expect(rows).toHaveCount(1)
  const hers = await scan(qrCode(page))
  await shot('unconfirmed')

  await confirm()
  await expect(rows).toHaveCount(2)
  await expect.poll(() => codeCalls).toBe(2)
  await expect(codeOf('Grace Hopper')).toBeVisible()
  await expect(codeOf('Lin Chen')).toHaveCount(0)
  expect(await scan(qrCode(page))).toBe(hers)

  answer()
  await codeOf('Lin Chen').click()
  await expect(qrCode(page)).toHaveAccessibleName(/Lin Chen$/)
  expect(await scan(qrCode(page))).not.toBe(hers)
  await shot('confirmed')
  expect(codeCalls).toBe(2)
})

test('an emailed link from before My tickets opens it with that Event in front, also after signing in', async ({
  page,
  request,
  playwright,
  baseURL,
}) => {
  const person = await personWithPassword(
    await playwright.request.newContext({ baseURL: baseURL ?? '' }),
    'Ada King',
  )
  const slugs = await threeUpcoming(person, request)
  await setOwnClientIp(page)
  const shot = screenshots(page)
  const old = `/your-events/${slugs['Design Assembly']}`
  await gotoHydrated(page, old)
  await page.getByRole('button', { name: 'Use a password' }).click()
  await signIn(page, person.email, password)
  await expect(page).toHaveURL(`/my-tickets?event=${slugs['Design Assembly']}`)
  await expectFront(page, 'Design Assembly')
  await shot('after-signing-in')
  await gotoHydrated(page, `/your-events/${slugs['Winter Gala']}`)
  await expectFront(page, 'Winter Gala')
  await gotoHydrated(page, '/your-events')
  await expectFront(page, 'Tech Summit')
})

test('a guest who signed out opens the link in their ticket email and gets back in with a code', async ({
  page,
  request,
}) => {
  const guest = await signInPage(page, 'Grace Hopper')
  const slugs = await threeUpcoming(guest, request)
  const slug = slugs['Design Assembly']
  const link = await linkInEmailTo(guest.email, "You're going to Design Assembly", ticketsLink)
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  await page.getByRole('banner').getByRole('button', { name: 'Grace Hopper' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()

  await gotoHydrated(page, link)
  await page.getByLabel('Email').fill(guest.email)
  await shot('sign-in')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByLabel('6-digit code').fill(await codeFor(guest.email))
  await shot('enter-code')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(`/my-tickets?event=${slug}`)
  await expectFront(page, 'Design Assembly')
  await shot('back-on-their-ticket')
})

test('an Event the account has no ticket for says so above the stack', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  for (const event of [slug, 'gone-abcd2345']) {
    await gotoHydrated(page, `/my-tickets?event=${event}`)
    await expect(page.getByText('This account has no tickets for this Event.')).toBeVisible()
    await expect(page.getByText('No upcoming tickets.')).toBeVisible()
    await shot(event === slug ? 'not-theirs' : 'unknown')
  }
})

test('Events past the first page can be loaded, and one linked from there is in front', async ({
  page,
  request,
}) => {
  const person = await signInPage(page, 'Ada King')
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  async function eventOn(day: number) {
    const date = `2099-05-${String(day).padStart(2, '0')}`
    const slug = await createEvent(owner, org, {
      title: `Day ${day}`,
      startsAt: `${date}T09:00`,
      endsAt: `${date}T17:00`,
    })
    await publishEvent(owner, org, slug)
    await register(person, slug)
    return slug
  }
  const slugs: string[] = []
  // A few at a time, so the server keeps up with the other tests.
  for (let day = 1; day <= 21; day += 7) {
    slugs.push(...(await Promise.all([0, 1, 2, 3, 4, 5, 6].map((more) => eventOn(day + more)))))
  }
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(page.getByText('1 of 20+')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Day 21/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(page.getByText('1 of 21')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Day 21/ })).toBeVisible()
  await shot('loaded')
  await gotoHydrated(page, `/my-tickets?event=${slugs.at(-1)}`)
  await expectFront(page, 'Day 21')
})

test.describe('on a 390px phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('tickets are swiped, and turn and change without moving when reduced motion is set', async ({
    page,
    request,
  }) => {
    await threeUpcoming(await signInPage(page, 'Ada King'), request)
    const shot = screenshots(page)
    await gotoHydrated(page, '/my-tickets')
    await expectFront(page, 'Tech Summit')
    await swipe(page, 'left')
    await expectFront(page, 'Design Assembly')
    await fitsViewport(page)
    await shot('swiped')

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await swipe(page, 'right')
    await expectFront(page, 'Tech Summit')
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    const row = page.getByRole('region', { name: 'Tickets' }).getByRole('button', { name: /QR/ })
    await row.scrollIntoViewIfNeeded()
    await row.click()
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    await expect(qrCode(page)).toBeInViewport({ ratio: 1 })
    await fitsViewport(page)
    await shot('reduced-motion-code')
  })

  test('the page works by keyboard, and fits both widths and modes', async ({ page, request }) => {
    const slugs = await threeUpcoming(await signInPage(page, 'Ada King'), request)
    const shot = screenshots(page)
    await gotoHydrated(page, `/my-tickets?event=${slugs['Tech Summit']}`)
    await expect(page.getByRole('button', { name: 'Show QR code', exact: true })).toBeEnabled()
    await expect(page.getByRole('region', { name: 'Tickets' })).toBeVisible()
    await page.getByRole('button', { name: 'Show QR code', exact: true }).press('Enter')
    await expect(qrCode(page)).toBeVisible()
    await page.getByRole('button', { name: 'Show ticket' }).press('Enter')
    await expect(qrCode(page)).toHaveCount(0)
    await settled(page)
    await layoutShots(page, shot, 'my-tickets')
  })
})

test.describe('the collection on a 390px phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('works by keyboard, fits both widths and modes, and stays still with reduced motion', async ({
    page,
    request,
  }) => {
    await twoPast(await signInPage(page, 'Ada King'), request)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const shot = screenshots(page)
    const still = async () =>
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    await gotoHydrated(page, '/my-tickets?tab=past')
    const link = collection(page).getByRole('link', { name: 'Founders Dinner' })
    await link.press('Enter')
    await expect(openTicket(page).getByRole('region', { name: 'Tickets' })).toBeVisible()
    await still()
    await expect(largeTicket(page)).toBeFocused()
    await page.keyboard.press('Space')
    await expect(stamp(page)).toBeInViewport({ ratio: 1 })
    await still()
    await layoutShots(page, shot, 'stamp')
    await openTicket(page).getByRole('button', { name: 'Turn it over' }).press('Enter')
    await still()
    await layoutShots(page, shot, 'large')
    await page.keyboard.press('Escape')
    await expect(openTicket(page)).toHaveCount(0)
    await expect(link).toBeFocused()
    await layoutShots(page, shot, 'collection')
  })
})

test('home shows the next ticket and opens it', async ({ page, request }) => {
  await threeUpcoming(await signInPage(page, 'Ada King'), request)
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { level: 1, name: 'Tech Summit' })).toBeVisible()
  await shot('home')
  await main.getByRole('link', { name: 'Show QR code' }).click()
  await expectFront(page, 'Tech Summit')
})
