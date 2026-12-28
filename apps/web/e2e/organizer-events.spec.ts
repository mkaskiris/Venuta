import { randomUUID } from 'node:crypto'
import type { APIRequestContext, Locator, Page } from '@playwright/test'
import {
  addMember,
  addPerformer,
  addSession,
  addTicketType,
  arrangePendingCheckout,
  cancelEvent,
  checkIn,
  createEvent,
  createOrg,
  publishEvent,
  recordPayment,
  register,
  registerAsSold,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { fitsViewport } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const title = 'Product Leaders Breakfast'

/** A Published Event with a free, a pending and a paid Registration. */
async function arrangeEvent(page: Page, request: APIRequestContext) {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const slug = await createEvent(owner, org, { title, capacity: 12 })
  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada Green'), slug)
  await arrangePendingCheckout(await signedInPerson(request, 'Pia Martin'), slug, 2500)
  await registerAsSold(await signedInPerson(request, 'Sam Ellis'), slug, {
    status: 'active',
    priceCents: 2500,
  })
  return { owner, org, slug }
}

/** Whether each of `buttons` is inside the screen from edge to edge, without scrolling sideways to it. */
function insideScreen(buttons: Locator) {
  return buttons.evaluateAll((found) =>
    found.map((button) => {
      const { left, right, width } = button.getBoundingClientRect()
      return width > 0 && left >= 0 && right <= document.documentElement.clientWidth
    }),
  )
}

/** The parts of the page whose content is wider than they are, so that it scrolls or is cut off. */
function overflowing(page: Page) {
  return page
    .getByRole('main')
    .locator('[data-slot="table-container"], tbody, tbody [role="row"], tbody [role="cell"]')
    .evaluateAll((parts) =>
      parts
        .filter((part) => part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 1)
        .map((part) => part.textContent),
    )
}

/**
 * Captures a screen at both widths in both colour schemes, checking that it never overflows, and
 * whatever `check` adds at each width.
 */
function capturing(page: Page) {
  const shot = screenshots(page, { fullPage: true })
  return async (screen: string, check?: () => Promise<void>) => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await check?.()
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        // Buttons transition their colours when the scheme flips; the still waits them out.
        await page.evaluate(async () => {
          await document.fonts.ready
          await Promise.all(document.getAnimations().map((a) => a.finished))
        })
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        )
        await shot(`${screen}-${width}-${colorScheme}`)
      }
    }
  }
}

test('an owner can read the Events list at desktop and phone widths', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  await publishEvent(owner, org, await createEvent(owner, org, { title }))
  await createEvent(owner, org, { title: `Design Assembly ${'a'.repeat(100)}` })
  const cancelled = await createEvent(owner, org, { title: 'Founders Forum' })
  await publishEvent(owner, org, cancelled)
  await cancelEvent(owner, org, cancelled)
  // Still 19 May in UTC and in every other zone here.
  await createEvent(owner, org, { title: 'Island Summit', timeZone: 'Pacific/Kiritimati' })
  const capture = capturing(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events`)
  const rows = page.getByRole('main').getByRole('listitem')
  await expect(rows).toHaveCount(4)
  for (const [name, status] of [
    [title, 'Published'],
    ['Design Assembly', 'Draft'],
    ['Founders Forum', 'Cancelled'],
    ['Island Summit', 'Draft'],
  ] as const) {
    const row = rows.filter({ has: page.getByRole('link', { name }) })
    await expect(row).toContainText('May 20, 2099')
    await expect(row).toContainText(status)
  }
  await capture('list')

  await expect(rows.locator('[data-slot=date-tile]')).toHaveText(Array(4).fill('20May'))
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await fitsViewport(page)
    // A second line would make the button taller than its 40px.
    const newEvent = await boxOf(page.getByRole('link', { name: 'New Event' }))
    expect(newEvent.height).toBe(40)
  }

  await rows.filter({ hasText: 'Island Summit' }).locator('time').click()
  await expect(page.getByRole('heading', { name: 'Island Summit' })).toBeVisible()
})

test('an owner loads more Events than fit the first page', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  await Promise.all(
    Array.from({ length: 21 }, (_, i) => createEvent(owner, org, { title: `Meetup ${i + 1}` })),
  )
  const shot = screenshots(page, { fullPage: true })

  await gotoHydrated(page, `/orgs/${org.slug}/events`)
  const rows = page.getByRole('main').getByRole('listitem')
  const loadMore = page.getByRole('button', { name: 'Load more' })
  await expect(rows).toHaveCount(20)
  await expect(loadMore).toBeVisible()
  await shot('first-page')
  await loadMore.click()
  await expect(rows).toHaveCount(21)
  await expect(loadMore).toHaveCount(0)
  await shot('all-events')
})

test('every organizer page shares one page width', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const event = await createEvent(owner, org, { title })
  const shot = screenshots(page)
  const url = `/orgs/${org.slug}`

  for (const path of ['', '/events', '/events/new', `/events/${event}`, '/members', '/settings']) {
    await gotoHydrated(page, `${url}${path}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    for (const [width, expected] of [
      [1440, [80, 1280, '32px']],
      [390, [0, 390, '16px']],
    ] as const) {
      await page.setViewportSize({ width, height: 844 })
      await fitsViewport(page)
      const edges = await page.getByRole('main').evaluate((main) => {
        const { left, width } = main.getBoundingClientRect()
        return [left, width, getComputedStyle(main).paddingLeft]
      })
      expect(edges, `${path} at ${width}px`).toEqual(expected)
    }
  }
  await shot('settings')
})

test("an owner can read the Org's Overview at desktop and phone widths", async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const capture = capturing(page)

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await expect(page.getByText('You are owner of this organization.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Leave organization' })).toBeVisible()
  await capture('org-overview')
})

test('an owner can start an Event and read a cancelled one at desktop and phone widths', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const cancelled = await createEvent(owner, org, { title: 'Founders Forum' })
  await publishEvent(owner, org, cancelled)
  await cancelEvent(owner, org, cancelled)
  const capture = capturing(page)

  const events = `/orgs/${org.slug}/events`
  await gotoHydrated(page, events)
  await page.getByRole('link', { name: 'New Event' }).click()
  await expect(page.getByRole('button', { name: 'Next' })).toBeVisible()
  await capture('new')

  await gotoHydrated(page, `${events}/${cancelled}`)
  await expect(page.getByText("This Event was cancelled, so it can't be edited.")).toBeVisible()
  await capture('cancelled')
})

test('an owner can edit an Event and read its attendees at desktop and phone widths', async ({
  page,
  request,
}) => {
  const { org, slug } = await arrangeEvent(page, request)
  const bo = await signedInPerson(request, 'Bo Arrived')
  await register(bo, slug)
  await checkIn(bo.email)
  const refunding = await signedInPerson(request, 'Cas Refund')
  await registerAsSold(refunding, slug, { status: 'cancelled', priceCents: 2500 })
  await recordPayment(refunding, {
    accountId: 'acct_e2e',
    paymentId: `pi_${randomUUID()}`,
    amountCents: 2500,
  })
  const longName = `Wolfeschlegelsteinhausen${'bergerdorff'.repeat(3)}`
  const longEmail = `${'maximiliana'.repeat(3)}${randomUUID().slice(0, 8)}@${'long-company-name.'.repeat(4)}example.com`
  await register(await signedInPerson(request, longName, undefined, longEmail), slug, 2)
  const capture = capturing(page)
  const events = `/orgs/${org.slug}/events`

  await gotoHydrated(page, `${events}/${slug}/details`)
  await expect(page.getByLabel('Title')).toHaveValue(title)
  const currency = page.getByRole('radiogroup', { name: 'Currency' })
  for (const code of ['EUR', 'GBP', 'USD'])
    await expect(currency.getByRole('radio', { name: code })).toBeDisabled()
  await expect(currency).toHaveAccessibleDescription('Fixed once the Event has orders.')
  await capture('details')

  await gotoHydrated(page, `${events}/${slug}/attendees`)
  await expect(page.getByRole('row', { name: /Sam Ellis/ })).toContainText('Paid')
  await expect(page.getByRole('row', { name: /Pia Martin/ })).toContainText('Payment pending')
  const checkIns = page.getByRole('main').getByRole('button', { name: /^Check in / })
  await expect(page.getByRole('row').filter({ hasText: longEmail })).toHaveCount(2)
  await capture('attendees', async () => {
    await expect(checkIns).toHaveCount(4)
    expect(await insideScreen(checkIns)).toEqual([true, true, true, true])
    expect(await overflowing(page)).toEqual([])
  })
})

test('an owner can read Overview, a Draft and Ticket Types with long names at desktop and phone widths', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await arrangeEvent(page, request)
  await addTicketType(owner, org, slug, {
    name: 'Early bird with breakfast and workshops',
    priceCents: 0,
    vatRateBp: 0,
    capacity: 5,
  })
  const draft = await createEvent(owner, org, { title: `Design Assembly ${'a'.repeat(100)}` })
  const capture = capturing(page)
  const events = `/orgs/${org.slug}/events`

  await gotoHydrated(page, `${events}/${slug}/tickets`)
  await expect(page.getByText('0 of 5 taken')).toBeVisible()
  await capture('tickets')

  await gotoHydrated(page, `${events}/${draft}`)
  await expect(page.getByText('This Event is ready to publish.')).toBeVisible()
  await capture('draft')

  await gotoHydrated(page, `${events}/${slug}`)
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('May 20, 2099')
  await expect(page.getByRole('main')).toContainText('Megaron')
  await expect(page.getByRole('term').first()).toBeVisible()
  await capture('detail')
})

test("an owner can read an Event's Media, Performers and Agenda with long names at desktop and phone widths", async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const slug = await createEvent(owner, org, { title })
  await publishEvent(owner, org, slug)
  const performerIds: string[] = []
  for (const performer of [
    { name: 'Ada Lovelace', headline: 'Head of Pricing', company: 'Analytical Engines' },
    { name: `Wolfeschlegelsteinhausen${'bergerdorff'.repeat(3)}` },
  ]) {
    performerIds.push((await addPerformer(owner, org, slug, performer)).id)
  }
  await addSession(owner, org, slug, {
    title: 'What we changed, what we kept and what our customers said about it',
    day: 1,
    startsAt: '09:30',
    endsAt: '10:15',
    room: 'Hall A',
    performerIds,
  })
  await addSession(owner, org, slug, { title: 'Party', day: 2, startsAt: '22:00', endsAt: '01:00' })
  const capture = capturing(page)
  const url = `/orgs/${org.slug}/events/${slug}`

  await gotoHydrated(page, `${url}/media`)
  await expect(page.getByRole('button', { name: /^Add image: / })).toHaveCount(2)
  await capture('media')

  const actions = page.getByRole('listitem').getByRole('button')
  await gotoHydrated(page, `${url}/line-up`)
  await expect(actions).toHaveCount(8)
  await capture('performers', async () => {
    expect(await insideScreen(actions)).toEqual(Array(8).fill(true))
  })

  await gotoHydrated(page, `${url}/agenda`)
  await expect(actions).toHaveCount(4)
  await capture('agenda', async () => {
    expect(await insideScreen(actions)).toEqual(Array(4).fill(true))
  })
})

test('staff can read the details, Performers and Agenda of an Event at desktop and phone widths', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const slug = await createEvent(owner, org, { title, description: 'Coffee, then three talks.' })
  await addMember(owner, org, await signInPage(page, 'Sam Staff'), 'staff')
  await addPerformer(owner, org, slug, { name: 'Ada Lovelace', bio: 'Writes programs.' })
  await addSession(owner, org, slug, {
    title: 'Opening',
    day: 1,
    startsAt: '09:30',
    endsAt: '10:15',
    description: 'Welcome.',
  })
  const capture = capturing(page)
  const url = `/orgs/${org.slug}/events/${slug}`
  for (const [section, shows] of [
    ['details', 'Coffee, then three talks.'],
    ['line-up', 'Writes programs.'],
    ['agenda', 'Welcome.'],
  ] as const) {
    await gotoHydrated(page, `${url}/${section}`)
    await expect(page.getByText(shows)).toBeVisible()
    await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
    await capture(`staff-${section}`)
  }
})
