import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addMember,
  checkIn,
  createEvent,
  createOrg,
  newEmail,
  publishEvent,
  recordPayment,
  register,
  registerAsSold,
  signedInPerson,
  signInPage,
  testStripeAccount,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo } from './mailpit'
import { gotoHydrated, holdRequest } from './session'
import { screenshots } from './shots'

/** Scrolls the attendee list to the top of the page, below the Event's form, for the screenshot. */
function showAttendees(page: Page) {
  return page.getByRole('heading', { name: 'Attendees' }).evaluate((el) => el.scrollIntoView())
}

test('an owner sees the attendee list, cancels a Registration and the attendee can register again', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', capacity: 50 })
  await publishEvent(owner, org, slug)
  const attendee = await signedInPerson(request, 'Ada Attendee')
  await register(attendee, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  const row = page.getByRole('row', { name: /Ada Attendee/ })
  await expect(row).toContainText(attendee.email)
  await expect(row).toContainText('Free')
  await expect(page.getByText('1 of 50 registered')).toBeVisible()
  await showAttendees(page)
  await shot('attendee-list')

  await page.getByRole('button', { name: "Cancel Ada Attendee's registration" }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText("Cancel Ada Attendee's registration?")
  await expect(dialog).toContainText(`We'll email Ada Attendee at ${attendee.email}`)
  await expect(dialog).not.toContainText('Stripe')
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await shot('confirm-cancel')
  await dialog.getByRole('button', { name: 'Cancel registration' }).click()

  await expect(dialog).toBeHidden()
  await expect(row).toContainText('Cancelled')
  await expect(page.getByText('0 of 50 registered')).toBeVisible()
  await shot('cancelled')

  const email = await emailTo(attendee.email, 'Your registration for Tech Summit was cancelled')
  expect(email.Text).toContain(`/events/${slug}`)

  await register(attendee, slug)
  await page.reload()
  await expect(page.getByRole('row', { name: /Ada Attendee/ })).toHaveCount(2)
  await expect(page.getByText('1 of 50 registered')).toBeVisible()
  await showAttendees(page)
  await shot('registered-again')
})

test('an admin cancels a paid Registration, told to refund it in Stripe, and the attendee is told the organizer handles refunds', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const admin = await signInPage(page, 'Alan Admin')
  // The owner and then the attendee share `request`'s cookies, so the owner finishes first.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', capacity: 50 })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, admin, 'admin')
  const attendee = await signedInPerson(request, 'Ada Attendee')
  await registerAsSold(attendee, slug, { status: 'active', priceCents: 12100 })
  const paymentId = `pi_${randomUUID()}`
  await recordPayment(attendee, { accountId: accountId ?? '', paymentId, amountCents: 12100 })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await expect(page.getByText('1 of 50 registered')).toBeVisible()
  await showAttendees(page)
  await page.getByRole('button', { name: "Cancel Ada Attendee's registration" }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Refunds are made in Stripe.')
  await expect(dialog.getByRole('link', { name: 'Open the payment in Stripe' })).toHaveAttribute(
    'href',
    `https://dashboard.stripe.com/${accountId}/test/payments/${paymentId}`,
  )
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await shot('confirm-cancel-paid')
  await dialog.getByRole('button', { name: 'Cancel registration' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('row', { name: /Ada Attendee/ })).toContainText('Cancelled')
  await expect(page.getByText('0 of 50 registered')).toBeVisible()
  await shot('cancelled-paid')

  const email = await emailTo(attendee.email, 'Your registration for Tech Summit was cancelled')
  expect(email.Text).toContain('The organizer handles refunds')
})

test('staff see the attendee list but cannot cancel a Registration', async ({ page, request }) => {
  const staff = await signInPage(page, 'Sam Staff')
  // The owner and then the attendee share `request`'s cookies, so the owner finishes first.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  const attendee = await signedInPerson(request, 'Ada Attendee')
  await register(attendee, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)

  await expect(page.getByRole('row', { name: /Ada Attendee/ })).toContainText('Free')
  await expect(page.getByText('1 registered')).toBeVisible()
  await showAttendees(page)
  await expect(page.getByRole('button', { name: /^Cancel/ })).toHaveCount(0)
  await shot('staff-attendee-list')
})

test('a Member sees pending, active and cancelled Registrations, each with the price it was sold at', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const sales = [
    {
      name: 'Pia Pending',
      status: 'pending',
      priceCents: 12100,
      shown: ['Payment pending Claimed', '€121.00'],
    },
    { name: 'Ada Active', status: 'active', priceCents: 4950, shown: ['Paid Claimed', '€49.50'] },
    {
      name: 'Cas Cancelled',
      status: 'cancelled',
      priceCents: 1005,
      shown: ['Cancelled Claimed', '€10.05'],
    },
  ] as const
  for (const { name, status, priceCents } of sales) {
    await registerAsSold(await signedInPerson(request, name), slug, { status, priceCents })
  }
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)

  for (const { name, shown } of sales) {
    const row = page.getByRole('row', { name: new RegExp(name) })
    for (const text of shown)
      await expect(row.getByRole('cell', { name: text, exact: true })).toBeVisible()
  }
  await showAttendees(page)
  await shot('attendee-prices')
})

test('the organizer sees the Buyer of each unnamed ticket', async ({ page, request }) => {
  const owner = await signInPage(page, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const buyer = await signedInPerson(request, 'Ada Buyer')
  await register(buyer, slug, 3)
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  const unnamed = page.getByRole('row').filter({ hasText: 'Unassigned' })
  await expect(unnamed).toHaveCount(2)
  await showAttendees(page)
  await expect(unnamed.first().getByRole('button', { name: /^Cancel/ })).toBeInViewport({
    ratio: 1,
  })
  await expect(unnamed.filter({ hasText: `Bought by Ada Buyer (${buyer.email})` })).toHaveCount(2)
  await expect(page.getByRole('row').filter({ hasText: 'Bought by' })).toHaveCount(2)
  await expect(page.getByRole('columnheader', { name: 'Ticket type' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'General admission', exact: true })).toHaveCount(3)
  await shot('unnamed-tickets')
})

test('an owner sees a checked-in Registration that can no longer be cancelled', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(owner, org, slug)
  const guest = newEmail()
  await register(owner, slug, [
    { name: 'Olive Owner', email: owner.email },
    { name: 'Grace Hopper', email: guest },
  ])
  await checkIn(guest)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  const grace = page.getByRole('row', { name: /Grace Hopper/ })
  await expect(grace).toContainText("It can't be cancelled while checked in.")
  await expect(grace.getByRole('button', { name: /Cancel/ })).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: "Cancel Olive Owner's registration" }),
  ).toBeVisible()
  await showAttendees(page)
  await shot('checked-in-attendee')
})

test('staff check in an unassigned seat at its Buyer’s name, see the time in the Event’s zone and undo it', async ({
  page,
  request,
}) => {
  const staff = await signInPage(page, 'Sam Staff')
  // The owner and then the Buyer share `request`'s cookies, so the owner finishes first.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', timeZone: 'Asia/Tokyo' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  const buyer = await signedInPerson(request, 'Ada Buyer')
  await register(buyer, slug, 2)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  const seat = page.getByRole('row').filter({ hasText: 'Unassigned' })
  await expect(seat).toContainText(`Bought by Ada Buyer (${buyer.email})`)
  await expect(seat).toContainText('General admission')
  const checkIn = seat.getByRole('button', { name: 'Check in Unassigned' })
  await showAttendees(page)
  await expect(checkIn).toBeVisible()
  await shot('check-in')

  await checkIn.click()
  await expect(seat).toContainText(/Checked in .*GMT\+9/)
  await expect(seat.getByRole('button', { name: "Undo Unassigned's check-in" })).toBeVisible()
  await expect(checkIn).toHaveCount(0)
  await shot('checked-in')

  await seat.getByRole('button', { name: "Undo Unassigned's check-in" }).click()
  await expect(checkIn).toBeVisible()
  await expect(seat).not.toContainText('Checked in')
  await shot('undone')
})

test('staff find a Buyer’s seats on a later page, check one in and undo it while the search stays', async ({
  page,
  request,
}) => {
  const staff = await signInPage(page, 'Sam Staff')
  // The owner and then each Buyer share `request`'s cookies, so each finishes before the next.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  const ada = await signedInPerson(request, 'Ada Buyer')
  await register(ada, slug, 3)
  await checkIn(ada.email)
  // Twenty newer seats fill the first page, so Ada's are on the second.
  await register(await signedInPerson(request, 'Bo Filler'), slug, 10)
  await register(await signedInPerson(request, 'Cy Filler'), slug, 10)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  const search = page.getByLabel('Find an attendee or buyer')
  const seats = page.getByRole('row').filter({ has: page.getByRole('cell') })
  const loadMore = page.getByRole('button', { name: 'Load more' })
  await expect(seats).toHaveCount(20)
  await expect(loadMore).toBeVisible()
  await expect(seats.filter({ hasText: 'Ada Buyer' })).toHaveCount(0)
  await showAttendees(page)
  await shot('search')

  const releaseSearch = await holdRequest(page, '**/api/rpc/event/listRegistrations')
  await search.fill('  ADA buy ')
  await expect(seats).toHaveCount(0)
  releaseSearch()
  await expect(seats).toHaveCount(3)
  await expect(loadMore).toBeHidden()
  const unassigned = seats.filter({ hasText: 'Unassigned' })
  await expect(unassigned.filter({ hasText: `Bought by Ada Buyer (${ada.email})` })).toHaveCount(2)
  await expect(seats.filter({ hasText: 'General admission' })).toHaveCount(3)
  const own = seats.filter({ hasText: /^Ada Buyer/ })
  await expect(own).toContainText('Checked in')
  await expect(unassigned.filter({ hasText: 'Checked in' })).toHaveCount(0)
  await shot('found')

  const seat = unassigned.first()
  await seat.getByRole('button', { name: 'Check in Unassigned' }).click()
  await expect(seat).toContainText('Checked in')
  await expect(unassigned.filter({ hasText: 'Checked in' })).toHaveCount(1)
  await expect(seats).toHaveCount(3)
  await expect(search).toHaveValue('  ADA buy ')
  await shot('checked-in')

  await seat.getByRole('button', { name: "Undo Unassigned's check-in" }).click()
  await expect(unassigned.filter({ hasText: 'Checked in' })).toHaveCount(0)
  await expect(seats).toHaveCount(3)
  await expect(search).toHaveValue('  ADA buy ')
  await shot('undone')

  await search.fill('nobody here')
  await expect(page.getByText('Nobody matches “nobody here”.')).toBeVisible()
  await expect(seats).toHaveCount(0)
  await shot('no-match')

  for (const term of ['example.com', '']) {
    await search.fill(term)
    await expect(seats).toHaveCount(20)
    await loadMore.click()
    await expect(seats).toHaveCount(23)
    await search.fill('Bo Filler')
    await expect(seats).toHaveCount(10)
    await search.fill(term)
    await expect(seats).toHaveCount(20)
    await expect(loadMore).toBeVisible()
  }

  await expect(seats.filter({ hasText: 'Ada Buyer' })).toHaveCount(0)
  await expect(page.getByText(/Nobody/)).toHaveCount(0)
  await shot('cleared')
})

test('an owner sees the refusal when a seat was cancelled after the list loaded', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const attendee = await signedInPerson(request, 'Ada Attendee')
  await register(attendee, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  const row = page.getByRole('row', { name: /Ada Attendee/ })
  const checkIn = row.getByRole('button', { name: 'Check in Ada Attendee' })
  await expect(checkIn).toBeVisible()
  const code = shortCodeOf(slug)
  const { viewer } = await attendee.rpc<{ viewer: { tickets: { id: string }[] } }>(
    'event/getPublished',
    { code },
  )
  const [ticket] = viewer.tickets
  if (!ticket) throw new Error('No ticket')
  await attendee.rpc('event/cancelRegistration', { code, registrationId: ticket.id })

  await checkIn.click()

  await expect(row.getByRole('alert')).toContainText('This ticket was already cancelled')
  await expect(row).toContainText('Cancelled')
  await expect(checkIn).toHaveCount(0)
  await showAttendees(page)
  await shot('check-in-refused')
})
