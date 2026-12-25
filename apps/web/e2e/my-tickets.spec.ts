import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  type ApiPerson,
  arrangePendingCheckout,
  cancelEvent,
  cancelTicket,
  checkIn,
  createEvent,
  createOrg,
  endEvent,
  eventWithFreeTicketTypes,
  newEmail,
  password,
  publishEvent,
  publishedEvent,
  recordPayment,
  register,
  registerAsSold,
  signedInPerson,
  signInPage,
  supportEmail,
} from './arrange'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { fitsViewport, layoutShots, settled } from './layout'
import { emailTo, messagesTo } from './mailpit'
import { scan } from './scan'
import { gotoHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'
import { qrCode, stack, swipe } from './stack'

test('a visitor signs in and returns to empty My tickets', async ({ page, request }) => {
  const person = await signedInPerson(request, 'Ada King')
  await setOwnClientIp(page)
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(page.getByLabel('Password')).toBeVisible()
  await shot('sign-in')
  await signIn(page, person.email, password)
  await expect(page).toHaveURL('/my-tickets')
  await expect(page.getByText('No upcoming tickets.')).toBeVisible()
  await shot('empty')
  await page.getByRole('link', { name: 'Past', exact: true }).click()
  await expect(page.getByText('No past Events.')).toBeVisible()
  await expect(page.getByText('No upcoming tickets.')).toHaveCount(0)
})

test('an Attendee finds past Events on the second tab', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Design Assembly' })
  const person = await signInPage(page, 'Ada King')
  await register(person, slug)
  await checkIn(person.email)
  await endEvent(slug)
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  await page.getByRole('main').getByRole('link', { name: 'My tickets' }).click()
  await expect(page.getByText('No upcoming tickets.')).toBeVisible()
  await expect(page.getByText('Design Assembly')).toHaveCount(0)
  await page.getByRole('link', { name: 'Past', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Past', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page.getByText('Megaron', { exact: false })).toBeVisible()
  await expect(page.getByText('Checked in', { exact: true })).toBeVisible()
  await shot('past')
  await page.getByRole('link', { name: 'Design Assembly' }).click()
  await expect(page.getByRole('region', { name: 'Tickets' })).toContainText('Your ticket')
  await expect(page.getByRole('link', { name: 'Past', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page.getByRole('button', { name: /QR code/ })).toHaveCount(0)
  await shot('past-ticket')
  await page.getByRole('button', { name: 'Ada King' }).click()
  const menu = page.getByRole('banner').getByRole('link', { name: 'My tickets' })
  await expect(menu).toBeVisible()
  await shot('account')
  await menu.click()
  await expect(page.getByText('No upcoming tickets.')).toBeVisible()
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
  await page.getByRole('link', { name: 'Tech Summit' }).click()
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
  await shot('cancelled-event')
})

/** Three upcoming Events of one Org, soonest last registered, each with one ticket of `person`. */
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

  const middle = await boxOf(stack(page))
  const at = { x: middle.x + middle.width / 2, y: middle.y + 200 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x - 60, at.y, { steps: 4 })
  await page.mouse.up()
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
  await page.reload()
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
  const { event } = await buyer.rpc<{ event: { ticketTypes: { id: string; name: string }[] } }>(
    'event/getPublished',
    { code },
  )
  const claimant = await signedInPerson(request, 'Lin Chen')
  const order = [
    [{ name: 'Ada King', email: buyer.email }],
    [
      { name: 'Grace Hopper', email: newEmail() },
      { name: 'Lin Chen', email: claimant.email },
    ],
  ]
  await buyer.rpc('event/register', {
    code,
    tickets: event.ticketTypes.map(({ id }, index) => ({
      ticketTypeId: id,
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
  const box = await boxOf(stack(page))
  await page.mouse.move(box.x + 200, box.y + 200)
  await page.mouse.down()
  await page.mouse.move(box.x + 100, box.y + 200, { steps: 4 })
  await page.mouse.up()
  await expect(qrCode(page)).toHaveAccessibleName(/General admission, Your ticket$/)
  expect(await scan(qrCode(page))).not.toBe(hers)
})

test('an emailed link from before My tickets opens it with that Event in front, also after signing in', async ({
  page,
  request,
  playwright,
  baseURL,
}) => {
  const person = await signedInPerson(
    await playwright.request.newContext({ baseURL: baseURL ?? '' }),
    'Ada King',
  )
  const slugs = await threeUpcoming(person, request)
  await setOwnClientIp(page)
  const shot = screenshots(page)
  const old = `/your-events/${slugs['Design Assembly']}`
  await gotoHydrated(page, old)
  await signIn(page, person.email, password)
  await expect(page).toHaveURL(`/my-tickets?event=${slugs['Design Assembly']}`)
  await expectFront(page, 'Design Assembly')
  await shot('after-signing-in')
  await gotoHydrated(page, `/your-events/${slugs['Winter Gala']}`)
  await expectFront(page, 'Winter Gala')
  await gotoHydrated(page, '/your-events')
  await expectFront(page, 'Tech Summit')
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
  test.slow()
  const person = await signInPage(page, 'Ada King')
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const last = { title: '', slug: '' }
  for (let day = 1; day <= 21; day++) {
    const date = `2099-05-${String(day).padStart(2, '0')}`
    last.title = `Day ${day}`
    last.slug = await createEvent(owner, org, {
      title: last.title,
      startsAt: `${date}T09:00`,
      endsAt: `${date}T17:00`,
    })
    await publishEvent(owner, org, last.slug)
    await register(person, last.slug)
  }
  const shot = screenshots(page)
  await gotoHydrated(page, '/my-tickets')
  await expect(page.getByText('1 of 20+')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Day 21/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(page.getByText('1 of 21')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Day 21/ })).toBeVisible()
  await shot('loaded')
  await gotoHydrated(page, `/my-tickets?event=${last.slug}`)
  await expectFront(page, last.title)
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
    await settled(page)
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

test('home shows the next ticket and opens it', async ({ page, request }) => {
  await threeUpcoming(await signInPage(page, 'Ada King'), request)
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'My tickets' })).toBeVisible()
  await expect(main.getByText('Winter Gala')).toHaveCount(0)
  await expect(main.locator('[data-slot=ticket]')).toBeVisible()
  await shot('home')
  await main.getByRole('link', { name: 'Tech Summit' }).click()
  await expectFront(page, 'Tech Summit')
})
