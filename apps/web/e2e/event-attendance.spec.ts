import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import {
  addMember,
  arrangePendingCheckout,
  cancelEvent,
  checkIn,
  createEvent,
  createOrg,
  endEvent,
  publishEvent,
  recordPayment,
  register,
  registerAsSold,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated, reloadHydrated } from './session'
import { screenshots } from './shots'

const main = (page: Page) => page.getByRole('main')
const attendeesLink = (page: Page) =>
  main(page).getByRole('link', { name: 'View attendees', exact: true })
const checkInLink = (page: Page) => main(page).getByRole('link', { name: 'Check in', exact: true })
const checkInOpen = (page: Page) => main(page).getByRole('heading', { name: 'Check-in is open' })

/** Expects Overview to show exactly these counts, each `label` with its number, and `bars` for a capacity. */
async function showsCounts(page: Page, counts: Record<string, string>, bars = 0) {
  const labels = main(page).getByRole('term')
  await expect(labels).toHaveText(Object.keys(counts))
  await expect(main(page).getByRole('definition')).toHaveText(Object.values(counts))
  await expect(main(page).locator('[data-slot=capacity-bar]')).toHaveCount(bars)
}

/** Pauses the page's clock around `change`, then runs it past the page's next recheck. */
async function whileOpen(page: Page, change: () => Promise<unknown>) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await change()
  await page.clock.runFor(10_000)
  await page.clock.resume()
}

test('an owner publishes a Draft from Overview and watches its active registrations arrive', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', capacity: 50 })
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await expect(page.getByRole('heading', { name: 'Event setup' })).toBeVisible()
  await shot('setup')
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByRole('heading', { name: 'Registrations' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Event setup' })).toHaveCount(0)
  await showsCounts(page, { Registered: '0 of 50', 'Checked in': '0', 'Still expected': '0' }, 1)

  // A seat still being paid for is not an active registration.
  await whileOpen(page, async () => {
    await arrangePendingCheckout(await signedInPerson(request, 'Pia Pending'), slug, 12100)
    await register(await signedInPerson(request, 'Ada Attendee'), slug, 2)
  })
  await showsCounts(page, { Registered: '2 of 50', 'Checked in': '0', 'Still expected': '2' }, 1)
  await shot('registrations')

  await attendeesLink(page).click()
  await expect(page).toHaveURL(`/orgs/${org.slug}/events/${slug}/attendees`)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('staff at the door see who is in and go on to check people in', async ({
    page,
    request,
  }) => {
    const staff = await signInPage(page, 'Sam Staff')
    // The owner and then each Person share `request`'s cookies, so each finishes before the next.
    const owner = await signedInPerson(request, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, { title: 'Tech Summit' })
    await publishEvent(owner, org, slug)
    await addMember(owner, org, staff, 'staff')
    await register(await signedInPerson(request, 'Bo Expected'), slug, 2)
    const ada = await signedInPerson(request, 'Ada Arrived')
    await register(ada, slug)
    const shot = screenshots(page)

    await page.clock.install()
    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
    await showsCounts(page, { Registered: '3', 'Checked in': '0', 'Still expected': '3' })
    // Someone else checks a seat in, and the open page follows.
    await whileOpen(page, () => checkIn(ada.email))
    await showsCounts(page, { Registered: '3', 'Checked in': '1', 'Still expected': '2' })
    await fitsViewport(page)
    await expect(checkInOpen(page)).toBeVisible()
    await expect(attendeesLink(page)).toBeVisible()
    await checkInLink(page).hover()
    await shot('at-the-door')

    await checkInLink(page).click()
    await expect(page).toHaveURL(`/orgs/${org.slug}/events/${slug}/attendees`)
    await expect(page.getByRole('button', { name: 'Scan tickets' })).toBeVisible()
  })
})

test('an admin sees who came to an ended Event', async ({ page, request }) => {
  const admin = await signInPage(page, 'Adam Admin')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', capacity: 50 })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, admin, 'admin')
  await register(await signedInPerson(request, 'Bo Missing'), slug, 2)
  const ada = await signedInPerson(request, 'Ada Arrived')
  await register(ada, slug)
  await checkIn(ada.email)
  await endEvent(slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await showsCounts(page, { Registered: '3 of 50', Attended: '1', 'Not checked in': '2' }, 1)
  await expect(checkInLink(page)).toHaveCount(0)
  await expect(checkInOpen(page)).toHaveCount(0)
  await expect(attendeesLink(page)).toBeVisible()
  await shot('ended')
})

test('an online Event shows only its registrations, before and after it ends', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Webinar',
    capacity: 50,
    location: { kind: 'online', url: 'https://meet.example.com/webinar' },
  })
  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await showsCounts(page, { Registered: '1 of 50' }, 1)
  await expect(checkInLink(page)).toHaveCount(0)
  await expect(checkInOpen(page)).toHaveCount(0)
  await expect(attendeesLink(page)).toBeVisible()
  await shot('online')

  await endEvent(slug)
  await reloadHydrated(page)
  await showsCounts(page, { Registered: '1 of 50' }, 1)
  await expect(checkInLink(page)).toHaveCount(0)
  await expect(checkInOpen(page)).toHaveCount(0)
  await expect(attendeesLink(page)).toBeVisible()
  await shot('online-ended')
})

test('an owner sees that an Event was cancelled and how many paid Orders still need a refund', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const paid = await createEvent(owner, org, { title: 'Tech Summit' })
  const free = await createEvent(owner, org, { title: 'Free Meetup' })
  const buyer = await signedInPerson(request, 'Ada Buyer')
  await publishEvent(owner, org, paid)
  await registerAsSold(buyer, paid, { status: 'active', priceCents: 12100 })
  await recordPayment(buyer, {
    accountId: 'acct_e2e',
    paymentId: `pi_${randomUUID()}`,
    amountCents: 12100,
  })
  await cancelEvent(owner, org, paid)
  await publishEvent(owner, org, free)
  await register(buyer, free)
  await cancelEvent(owner, org, free)
  const shot = screenshots(page)
  const notice = page.getByText("This Event was cancelled, so it can't be edited.")

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${paid}`)
  await expect(notice).toBeVisible()
  await expect(page.getByText('1 paid Order needs a refund')).toBeVisible()
  // Nobody checks in at a cancelled Event, so the open page never rechecks.
  let rechecks = 0
  page.on('request', (sent) => {
    if (sent.url().endsWith('/api/rpc/event/listRegistrations')) rechecks++
  })
  await whileOpen(page, async () => {})
  expect(rechecks).toBe(0)
  await expect(main(page).getByRole('term')).toHaveCount(0)
  await shot('cancelled')
  await attendeesLink(page).click()
  await expect(page).toHaveURL(`/orgs/${org.slug}/events/${paid}/attendees`)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${free}`)
  await expect(notice).toBeVisible()
  await expect(attendeesLink(page)).toBeVisible()
  await expect(page.getByText(/needs? a refund/)).toHaveCount(0)
})
