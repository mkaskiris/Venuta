import { randomUUID } from 'node:crypto'
import type { APIRequestContext, Locator, Page } from '@playwright/test'
import {
  addMember,
  addSession,
  addSpeaker,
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

test('an owner can read and edit Events at desktop and phone widths', async ({ page, request }) => {
  const { owner, org } = await arrangeEvent(page, request)
  await createEvent(owner, org, { title: 'Design Assembly' })
  const cancelled = await createEvent(owner, org, { title: 'Founders Forum' })
  await publishEvent(owner, org, cancelled)
  await cancelEvent(owner, org, cancelled)
  const capture = capturing(page)

  const events = `/orgs/${org.slug}/events`
  await gotoHydrated(page, events)
  for (const [name, status] of [
    [title, 'Published'],
    ['Design Assembly', 'Draft'],
    ['Founders Forum', 'Cancelled'],
  ] as const) {
    const item = page.getByRole('listitem').filter({ has: page.getByRole('link', { name }) })
    await expect(item).toContainText('May 20, 2099')
    await expect(item).toContainText(status)
  }
  await capture('list')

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
  const longName = `Wolfeschlegelsteinhausen${'bergerdorff'.repeat(5)}`
  const longEmail = `${'maximiliana'.repeat(3)}${randomUUID().slice(0, 8)}@${'long-company-name.'.repeat(4)}example.com`
  await register(await signedInPerson(request, longName, undefined, longEmail), slug, 2)
  const capture = capturing(page)
  const events = `/orgs/${org.slug}/events`

  await gotoHydrated(page, `${events}/${slug}/details`)
  await expect(page.getByLabel('Title')).toHaveValue(title)
  await expect(page.getByLabel('Currency')).toBeDisabled()
  await expect(page.getByLabel('Currency')).toHaveAccessibleDescription(
    'Fixed once the Event has orders.',
  )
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

test("an owner can read an Event's Media, Speakers and Agenda with long names at desktop and phone widths", async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const slug = await createEvent(owner, org, { title })
  await publishEvent(owner, org, slug)
  const speakerIds: string[] = []
  for (const speaker of [
    { name: 'Ada Lovelace', headline: 'Head of Pricing', company: 'Analytical Engines' },
    { name: `Wolfeschlegelsteinhausen${'bergerdorff'.repeat(5)}` },
  ]) {
    speakerIds.push((await addSpeaker(owner, org, slug, speaker)).id)
  }
  await addSession(owner, org, slug, {
    title: 'What we changed, what we kept and what our customers said about it',
    day: 1,
    startsAt: '09:30',
    endsAt: '10:15',
    room: 'Hall A',
    speakerIds,
  })
  await addSession(owner, org, slug, { title: 'Party', day: 2, startsAt: '22:00', endsAt: '01:00' })
  const capture = capturing(page)
  const url = `/orgs/${org.slug}/events/${slug}`

  await gotoHydrated(page, `${url}/media`)
  await expect(page.getByRole('button', { name: 'Upload' })).toHaveCount(2)
  await capture('media')

  const actions = page.getByRole('listitem').getByRole('button')
  await gotoHydrated(page, `${url}/speakers`)
  await expect(actions).toHaveCount(8)
  await capture('speakers', async () => {
    expect(await insideScreen(actions)).toEqual(Array(8).fill(true))
  })

  await gotoHydrated(page, `${url}/agenda`)
  await expect(actions).toHaveCount(4)
  await capture('agenda', async () => {
    expect(await insideScreen(actions)).toEqual(Array(4).fill(true))
  })
})

test('staff can read the details, Speakers and Agenda of an Event at desktop and phone widths', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const slug = await createEvent(owner, org, { title, description: 'Coffee, then three talks.' })
  await addMember(owner, org, await signInPage(page, 'Sam Staff'), 'staff')
  await addSpeaker(owner, org, slug, { name: 'Ada Lovelace', bio: 'Writes programs.' })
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
    ['speakers', 'Writes programs.'],
    ['agenda', 'Welcome.'],
  ] as const) {
    await gotoHydrated(page, `${url}/${section}`)
    await expect(page.getByText(shows)).toBeVisible()
    await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
    await capture(`staff-${section}`)
  }
})
