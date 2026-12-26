import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import {
  addMember,
  addPresetQuestion,
  addQuestion,
  arrangePendingCheckout,
  cancelTicket,
  checkIn,
  createEvent,
  createOrg,
  endEvent,
  newEmail,
  publishEvent,
  recordPayment,
  recordRefund,
  register,
  registerAsSold,
  signedInPerson,
  signInPage,
  startEvent,
  testStripeAccount,
  undoCheckIn,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport, settled } from './layout'
import { emailTo } from './mailpit'
import { choose, menuOf } from './menu'
import { gotoHydrated, holdRequest } from './session'
import { screenshots } from './shots'

/** Scrolls the attendee list to the top of the page for the screenshot. */
function showAttendees(page: Page) {
  return page.getByRole('heading', { name: 'Attendees' }).evaluate((el) => el.scrollIntoView())
}

const listRegistrations = '**/api/rpc/event/listRegistrations'

/** The attendee rows on screen, whether or not they can be used. */
const shownRows = (page: Page) => page.locator('tbody tr')

/** The labels of the rows' buttons and links that a pointer or the keyboard can reach. */
function usableActions(page: Page) {
  return shownRows(page)
    .locator('a, button')
    .evaluateAll((actions: HTMLElement[]) =>
      actions
        .filter((action) => {
          action.scrollIntoView({ block: 'center', inline: 'center' })
          const { x, y, width, height } = action.getBoundingClientRect()
          const atPoint = document.elementFromPoint(x + width / 2, y + height / 2)
          action.focus()
          return action.contains(atPoint) || document.activeElement === action
        })
        .map((action) => action.ariaLabel),
    )
}

/** Pauses the page's clock, so the five-second refresh can't take a hold before a search does. */
async function pauseClock(page: Page) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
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

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const row = page.getByRole('row', { name: /Ada Attendee/ })
  await expect(row).toContainText(attendee.email)
  await expect(row).toContainText('Free')
  await expect(page.getByText('1 of 50 registered')).toBeVisible()
  // The Event asks nothing.
  await expect(row.getByText('Answers')).toHaveCount(0)
  await showAttendees(page)
  await shot('attendee-list')

  await choose(page, 'Ada Attendee', 'Cancel registration')
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText("Cancel Ada Attendee's registration?")
  await expect(dialog).toContainText(`We'll email Ada Attendee at ${attendee.email}`)
  await expect(dialog).not.toContainText('Stripe')
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await shot('confirm-cancel')
  await dialog.getByRole('button', { name: 'Keep registration' }).click()
  await expect(dialog).toBeHidden()
  await expect(row).toContainText('Free')
  await expect(menuOf(row, 'Ada Attendee')).toBeFocused()

  await choose(page, 'Ada Attendee', 'Cancel registration')
  await dialog.getByRole('button', { name: 'Cancel registration' }).click()

  await expect(dialog).toBeHidden()
  await expect(row).toContainText('Cancelled')
  await expect(page.getByText('0 of 50 registered')).toBeVisible()
  await shot('cancelled')

  const email = await emailTo(attendee.email, 'Your registration for Tech Summit was cancelled')
  expect(email.Text).toContain(`/my-tickets?event=${slug}`)

  await register(attendee, slug)
  await page.reload()
  await expect(page.getByRole('row', { name: /Ada Attendee/ })).toHaveCount(2)
  await expect(page.getByText('1 of 50 registered')).toBeVisible()
  await showAttendees(page)
  await shot('registered-again')
})

test('an owner who cancels a Registration sees its place free again in Tickets', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', capacity: 1 })
  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  const shot = screenshots(page)
  const sections = page.getByRole('navigation', { name: 'Event sections' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(page.getByText('1 of 1 taken')).toBeVisible()
  await shot('tickets-full')

  // Links, not page loads, which would drop the cached count.
  await sections.getByRole('link', { name: 'Attendees' }).click()
  await choose(page, 'Ada Attendee', 'Cancel registration')
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('button', { name: 'Cancel registration' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('row', { name: /Ada Attendee/ })).toContainText('Cancelled')

  await sections.getByRole('link', { name: 'Tickets' }).click()
  await expect(page.getByRole('heading', { name: 'Ticket types' })).toBeVisible()
  await shot('tickets-after-cancel')
  await expect(page.getByText('0 of 1 taken')).toBeVisible()
})

test('an owner cancels a Registration while the Event is running, but not once it has ended', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  await register(await signedInPerson(request, 'Bo Baker'), slug)
  await startEvent(slug)
  const shot = screenshots(page)
  const ada = page.getByRole('row', { name: /Ada Attendee/ })
  const bo = page.getByRole('row', { name: /Bo Baker/ })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await choose(page, 'Ada Attendee', 'Cancel registration')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel registration' }).click()
  await expect(ada).toContainText('Cancelled')
  await expect(menuOf(bo, 'Bo Baker')).toBeVisible()
  await expect(menuOf(page, 'Ada Attendee')).toHaveCount(0)
  await showAttendees(page)
  await shot('cancelled-while-running')

  await endEvent(slug)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(bo).toBeVisible()
  await expect(bo.getByRole('button')).toHaveCount(0)
  await showAttendees(page)
  await shot('ended')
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

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(page.getByText('1 of 50 registered')).toBeVisible()
  await showAttendees(page)
  await choose(page, 'Ada Attendee', 'Cancel registration')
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

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)

  await expect(page.getByRole('row', { name: /Ada Attendee/ })).toContainText('Free')
  await expect(page.getByText('1 registered')).toBeVisible()
  await showAttendees(page)
  await expect(menuOf(page, 'Ada Attendee')).toHaveCount(0)
  await shot('staff-attendee-list')
})

test('staff on a phone open what each ticket answered, and Escape returns them to its link', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const staff = await signInPage(page, 'Sam Staff')
  // The owner and then the attendee share `request`'s cookies, so the owner finishes first.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const dietary = await addPresetQuestion(owner, org, slug, 'dietary')
  const accessibility = await addPresetQuestion(owner, org, slug, 'accessibility')
  await addQuestion(owner, org, slug, {
    label: 'What do you hope to learn?',
    type: 'short_text',
    required: false,
  })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  const picked = dietary.choices.filter(({ label }) => label === 'Vegan' || label === 'Gluten-free')
  await register(await signedInPerson(request, 'Ada Attendee'), slug, 2, [
    { questionId: dietary.id, choiceIds: picked.map(({ id }) => id) },
    // The longest answer, without a space to break at.
    { questionId: accessibility.id, text: 'Wheelchair'.repeat(50) },
  ])
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(page.getByRole('button', { name: 'Answers from Unassigned' })).toBeVisible()
  const link = page.getByRole('button', { name: 'Answers from Ada Attendee' })
  await showAttendees(page)
  await shot('answers-links')

  await link.click()
  const dialog = page.getByRole('dialog', { name: 'Ada Attendee' })
  await expect(dialog.getByRole('term')).toHaveText([
    'Dietary needs',
    'Accessibility needs',
    'What do you hope to learn?',
  ])
  await expect(dialog.getByRole('definition')).toHaveText([
    'Vegan Gluten-free',
    /^(Wheelchair){50}$/,
    'No answer',
  ])
  await settled(page)
  await expect(dialog).toBeInViewport({ ratio: 1 })
  await fitsViewport(page)
  await shot('answers')

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(link).toBeFocused()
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
      shown: ['Payment pending Claimed', 'General admission Price €121.00'],
    },
    {
      name: 'Ada Active',
      status: 'active',
      priceCents: 4950,
      shown: ['Paid Claimed', 'General admission Price €49.50'],
    },
    {
      name: 'Cas Cancelled',
      status: 'cancelled',
      priceCents: 1005,
      shown: ['Cancelled Claimed', 'General admission Price €10.05'],
    },
  ] as const
  for (const { name, status, priceCents } of sales) {
    const buyer = await signedInPerson(request, name)
    if (status === 'pending') await arrangePendingCheckout(buyer, slug, priceCents)
    else await registerAsSold(buyer, slug, { status, priceCents })
  }
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)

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
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const unnamed = page.getByRole('row').filter({ hasText: 'Unassigned' })
  await expect(unnamed).toHaveCount(2)
  await showAttendees(page)
  await expect(menuOf(unnamed.first(), 'Unassigned')).toBeInViewport({ ratio: 1 })
  await expect(unnamed.filter({ hasText: `Bought by Ada Buyer (${buyer.email})` })).toHaveCount(2)
  await expect(page.getByRole('row').filter({ hasText: 'Bought by' })).toHaveCount(2)
  await expect(page.getByRole('columnheader', { name: 'Ticket', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'General admission Price Free' })).toHaveCount(3)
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

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const grace = page.getByRole('row', { name: /Grace Hopper/ })
  await expect(grace).toContainText("It can't be cancelled while checked in.")
  await expect(menuOf(page, 'Grace Hopper')).toHaveCount(0)
  await expect(menuOf(page, 'Olive Owner')).toBeVisible()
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

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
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

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const search = page.getByLabel('Find an attendee or buyer')
  const seats = page.getByRole('row').filter({ has: page.getByRole('cell') })
  const loadMore = page.getByRole('button', { name: 'Load more' })
  await expect(seats).toHaveCount(20)
  await expect(loadMore).toBeVisible()
  await expect(seats.filter({ hasText: 'Ada Buyer' })).toHaveCount(0)
  await showAttendees(page)
  await shot('search')

  await pauseClock(page)
  const releaseSearch = await holdRequest(page, listRegistrations)
  await search.fill('  ADA buy ')
  await page.clock.runFor(250)
  await expect(page.getByText('Updating the list…')).toBeAttached()
  await expect(shownRows(page)).toHaveCount(20)
  expect(await usableActions(page)).toEqual([])
  releaseSearch()
  await page.clock.resume()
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

test('staff search once they pause typing, while clearing and the filter apply at once', async ({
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
  await register(await signedInPerson(request, 'Ada Expected'), slug)
  const bo = await signedInPerson(request, 'Bo Arrived')
  await register(bo, slug)
  await checkIn(bo.email)
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const search = page.getByLabel('Find an attendee or buyer')
  const seats = page.getByRole('row').filter({ has: page.getByRole('cell') })
  const noMatch = page.getByText('Nobody matches “Nobody”.')
  await expect(seats).toHaveCount(2)
  // The five-second refresh repeats the current search, so only a different one counts.
  const searches = ['all: ']
  page.on('request', (sent) => {
    if (!sent.url().endsWith('/api/rpc/event/listRegistrations')) return
    const { search, attendance = 'all' } = sent.postDataJSON().json
    const listed = `${attendance}: ${search}`
    if (listed !== searches.at(-1)) searches.push(listed)
  })

  await pauseClock(page)
  await search.pressSequentially('Nob')
  await page.clock.runFor(200)
  await search.pressSequentially('ody')
  await page.clock.runFor(249)
  await expect(search).toHaveValue('Nobody')
  await expect(seats).toHaveCount(2)
  await showAttendees(page)
  await shot('typing')
  await page.clock.runFor(1)
  await expect.poll(() => searches.at(-1)).toBe('all: Nobody')
  await page.clock.resume()
  await expect(noMatch).toBeVisible()
  await shot('searched')

  await pauseClock(page)
  await search.pressSequentially(' else')
  await expect(search).toHaveValue('Nobody else')
  await expect(noMatch).toBeVisible()
  await shot('typing-more')
  await search.fill('')
  await expect.poll(() => searches.at(-1)).toBe('all: ')
  await page.clock.runFor(250)
  await page.clock.resume()
  await expect(noMatch).toBeHidden()
  await expect(seats).toHaveCount(2)
  await shot('cleared')

  await pauseClock(page)
  await search.pressSequentially('bo arr')
  await page.getByLabel('Attendance').selectOption({ label: 'Checked in' })
  await expect.poll(() => searches.at(-1)).toBe('checked_in: bo arr')
  await page.clock.runFor(250)
  await page.clock.resume()
  await expect(seats).toHaveCount(1)
  await expect(seats).toContainText('Bo Arrived')
  await shot('filtered')

  expect(searches).toEqual(['all: ', 'all: Nobody', 'all: ', 'checked_in: bo arr'])
})

test('an owner keeps the old rows on screen, out of reach, until a search or filter answers', {
  tag: '@motion',
}, async ({ page, request }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  // The four newest seats lead the first page; the fillers make a second one.
  await register(await signedInPerson(request, 'Di Filler'), slug, 10)
  await register(await signedInPerson(request, 'Ed Filler'), slug, 10)
  const cas = await signedInPerson(request, 'Cas Refund')
  await registerAsSold(cas, slug, { status: 'cancelled', priceCents: 12100 })
  await recordPayment(cas, {
    accountId: 'acct_e2e',
    paymentId: `pi_${randomUUID()}`,
    amountCents: 12100,
  })
  const bo = await signedInPerson(request, 'Bo Arrived')
  await register(bo, slug)
  await checkIn(bo.email)
  await register(await signedInPerson(request, 'Ada Expected'), slug)
  const shot = screenshots(page)

  const rows = shownRows(page)
  const search = page.getByLabel('Find an attendee or buyer')
  const attendance = page.getByLabel('Attendance')
  const refunds = page.getByText('1 paid Order needs a refund')
  const loading = page.getByText('Loading…')
  const updating = page.getByText('Updating the list…')
  const loadMore = page.getByRole('button', { name: 'Load more' })
  const nobody = page.getByText(/^Nobody/)

  await page.clock.install()
  const releaseFirst = await holdRequest(page, listRegistrations)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(loading).toBeVisible()
  await expect(updating).toHaveCount(0)
  await showAttendees(page)
  await shot('first-visit')
  releaseFirst()
  await expect(rows).toHaveCount(20)
  await expect(loading).toHaveCount(0)
  await expect(loadMore).toBeVisible()
  expect(await usableActions(page)).toEqual(
    expect.arrayContaining([
      'Check in Ada Expected',
      'More actions for Ada Expected',
      "Undo Bo Arrived's check-in",
      "Open Cas Refund's payment in Stripe",
    ]),
  )
  await showAttendees(page)
  await shot('list')

  /** Expects `count` old rows on screen, out of reach, while the held answer to `change` is awaited. */
  async function keepsRowsDuring(change: () => Promise<unknown>, count: number) {
    await pauseClock(page)
    const release = await holdRequest(page, listRegistrations)
    await change()
    await expect(updating).toBeAttached()
    await expect(rows).toHaveCount(count)
    expect(await usableActions(page)).toEqual([])
    await expect(refunds).toBeVisible()
    await expect(loadMore).toHaveCount(0)
    await expect(loading).toHaveCount(0)
    await expect(search).toBeEditable()
    await expect(attendance).toBeEnabled()
    await showAttendees(page)
    return async () => {
      release()
      await page.clock.resume()
      await expect(updating).toHaveCount(0)
    }
  }
  const type = (text: string) => async () => {
    await search.fill(text)
    await page.clock.runFor(250)
  }

  // Held as it starts, or a slow machine reaches its end before the checks below.
  await page.evaluate(() => {
    document.addEventListener('transitionrun', function hold({ target }) {
      if (!(target instanceof Element && target.matches('[inert]'))) return
      document.removeEventListener('transitionrun', hold)
      for (const animation of target.getAnimations()) animation.pause()
    })
  })
  const answerNobody = await keepsRowsDuring(type('nobody here'), 20)
  await expect(nobody).toHaveCount(0)
  // The fade holds off for 200 ms, then runs.
  const fade = page.locator('[inert]')
  const opacityAt = (ms: number) =>
    fade.evaluate((el, at) => {
      for (const animation of el.getAnimations()) animation.currentTime = at
      return Number(getComputedStyle(el).opacity)
    }, ms)
  expect(await opacityAt(199)).toBe(1)
  expect(await opacityAt(1000)).toBeLessThan(1)
  await shot('searching')
  await answerNobody()
  await expect(nobody).toHaveText('Nobody matches “nobody here”.')
  await expect(rows).toHaveCount(0)
  await showAttendees(page)
  await shot('no-match')

  const answerAda = await keepsRowsDuring(type('ada exp'), 0)
  await expect(nobody).toHaveText('Nobody matches “nobody here”.')
  await answerAda()
  await expect(nobody).toHaveCount(0)
  await expect(rows).toHaveCount(1)
  expect(await usableActions(page)).toContain('Check in Ada Expected')

  const answerCleared = await keepsRowsDuring(() => search.fill(''), 1)
  await shot('clearing')
  await answerCleared()
  await expect(rows).toHaveCount(20)

  const answerFiltered = await keepsRowsDuring(
    () => attendance.selectOption({ label: 'Checked in' }),
    20,
  )
  await shot('filtering')
  await answerFiltered()
  await expect(rows).toHaveCount(1)
  expect(await usableActions(page)).toEqual(["Undo Bo Arrived's check-in"])
  await showAttendees(page)
  await shot('filtered')
})

test('staff see a failed search with the old rows still out of reach until a retry answers', async ({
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
  await register(await signedInPerson(request, 'Ada Expected'), slug)
  await register(await signedInPerson(request, 'Bo Expected'), slug)
  const shot = screenshots(page)
  const rows = shownRows(page)
  const failed = page.getByText('Something went wrong. Try again.')
  const updating = page.getByText('Updating the list…')

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(rows).toHaveCount(2)
  await pauseClock(page)
  await page.route(listRegistrations, (route) => route.fulfill({ status: 500 }))
  await page.getByLabel('Find an attendee or buyer').fill('Ada')
  // Runs the page's clock through the query's own retries.
  await expect(async () => {
    await page.clock.runFor(1000)
    await expect(failed).toBeVisible({ timeout: 100 })
  }).toPass()
  await expect(updating).toHaveCount(0)
  await expect(rows).toHaveCount(2)
  expect(await usableActions(page)).toEqual([])
  await showAttendees(page)
  await shot('search-failed')

  // The five-second refresh tries again: the error stays until it answers.
  await page.unroute(listRegistrations)
  const release = await holdRequest(page, listRegistrations)
  const retried = page.waitForRequest(listRegistrations)
  await page.clock.runFor(5000)
  await retried
  await expect(failed).toBeVisible()
  await expect(rows).toHaveCount(2)
  expect(await usableActions(page)).toEqual([])
  release()
  await page.clock.resume()
  await expect(failed).toHaveCount(0)
  await expect(rows).toHaveCount(1)
  expect(await usableActions(page)).toEqual(['Check in Ada Expected'])
  await showAttendees(page)
  await shot('recovered')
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

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const row = page.getByRole('row', { name: /Ada Attendee/ })
  const checkIn = row.getByRole('button', { name: 'Check in Ada Attendee' })
  await expect(checkIn).toBeVisible()
  await cancelTicket(attendee, slug)

  await checkIn.click()

  await expect(row.getByRole('alert')).toContainText('This ticket was already cancelled')
  await expect(row).toContainText('Cancelled')
  await expect(checkIn).toHaveCount(0)
  await showAttendees(page)
  await shot('check-in-refused')
})

test('on a phone staff see why an Undo was refused, with the attendee it is about', async ({
  page,
  request,
}) => {
  const staff = await signInPage(page, 'Sam Staff')
  // The owner and then the attendee share `request`'s cookies, so the owner finishes first.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  const attendee = await signedInPerson(request, 'Ada Attendee')
  await register(attendee, slug)
  await checkIn(attendee.email)
  await register(await signedInPerson(request, 'Bo Attendee'), slug)
  const shot = screenshots(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const row = page.getByRole('row', { name: /^Ada Attendee/ })
  const undo = row.getByRole('button', { name: "Undo Ada Attendee's check-in" })
  await expect(undo).toBeVisible()
  await undoCheckIn(staff, org, slug, attendee.email)

  await undo.click()

  const refusal = row.getByRole('alert')
  await expect(refusal).toContainText('This ticket changed since you opened it.')
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(row.getByRole('button', { name: 'Check in Ada Attendee' })).toBeVisible()
  await showAttendees(page)
  await expect(refusal).toBeInViewport({ ratio: 1 })
  await shot('undo-refused')
})

test('staff see how many have arrived and filter the seats still expected, together with the search', async ({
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
  await arrangePendingCheckout(await signedInPerson(request, 'Pia Pending'), slug, 12100)
  await registerAsSold(await signedInPerson(request, 'Cas Cancelled'), slug, {
    status: 'cancelled',
    priceCents: 0,
  })
  const ada = await signedInPerson(request, 'Ada Arrived')
  await register(ada, slug)
  await checkIn(ada.email)
  // Twenty-one seats still expected: more than a page.
  await register(await signedInPerson(request, 'Bo Filler'), slug, 10)
  await register(await signedInPerson(request, 'Cy Filler'), slug, 10)
  await register(await signedInPerson(request, 'Di Filler'), slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const totals = page.getByRole('status')
  const attendance = page.getByLabel('Attendance')
  const search = page.getByLabel('Find an attendee or buyer')
  const seats = page.getByRole('row').filter({ has: page.getByRole('cell') })
  const loadMore = page.getByRole('button', { name: 'Load more' })
  await expect(totals).toHaveText('1 of 22 checked in')
  await expect(attendance).toHaveValue('all')
  await expect(seats).toHaveCount(20)
  await showAttendees(page)
  await shot('totals')

  await attendance.selectOption({ label: 'Not checked in' })
  await expect(seats).toHaveCount(20)
  await loadMore.click()
  await expect(seats).toHaveCount(21)
  await expect(loadMore).toBeHidden()
  await expect(seats.filter({ hasText: /Ada Arrived|Pia Pending|Cas Cancelled/ })).toHaveCount(0)
  await expect(totals).toHaveText('1 of 22 checked in')
  await shot('not-checked-in')

  await attendance.selectOption({ label: 'Checked in' })
  await expect(seats).toHaveCount(1)
  await expect(seats).toContainText('Ada Arrived')
  await attendance.selectOption({ label: 'Not checked in' })
  await expect(seats).toHaveCount(20)
  await expect(loadMore).toBeVisible()

  await search.fill('cy fill')
  await expect(seats).toHaveCount(10)
  await seats.getByRole('button', { name: 'Check in Cy Filler' }).click()
  await expect(seats).toHaveCount(9)
  await expect(totals).toHaveText('2 of 22 checked in')
  await expect(attendance).toHaveValue('not_checked_in')
  await expect(search).toHaveValue('cy fill')
  await shot('checked-in')

  await attendance.selectOption({ label: 'Checked in' })
  await expect(seats).toHaveCount(1)
  await seats.getByRole('button', { name: "Undo Cy Filler's check-in" }).click()
  await expect(page.getByText('Nobody matches “cy fill”.')).toBeVisible()
  await expect(totals).toHaveText('1 of 22 checked in')
  await expect(attendance).toHaveValue('checked_in')
  await shot('undone')

  await search.fill('')
  await expect(seats).toHaveCount(1)
  await expect(seats).toContainText('Ada Arrived')
  await attendance.selectOption({ label: 'All' })
  await expect(seats).toHaveCount(20)
  await loadMore.click()
  await expect(seats).toHaveCount(24)
  await expect(seats.filter({ hasText: 'Pia Pending' })).toContainText('Payment pending')
  await expect(seats.filter({ hasText: 'Cas Cancelled' })).toContainText('Cancelled')
  await shot('all')
})

test('on a phone an owner and staff read all of an attendee, with payment links for the owner alone', async ({
  page,
  browser,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    timeZone: 'Asia/Tokyo',
    look: 'ember',
  })
  await publishEvent(owner, org, slug)
  const invoiceId = `in_${randomUUID()}`
  const cas = await signedInPerson(request, 'Cas Refund')
  await registerAsSold(cas, slug, { status: 'cancelled', priceCents: 12100 })
  await recordPayment(cas, {
    accountId: 'acct_e2e',
    paymentId: `pi_${randomUUID()}`,
    invoiceId,
    amountCents: 12100,
  })
  await recordRefund(cas, slug, 5000)
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  const door = await browser.newPage()
  const staff = await signInPage(door, 'Sam Staff')
  await addMember(owner, org, staff, 'staff')
  const shot = screenshots(page)
  const url = `/orgs/${org.slug}/events/${slug}/attendees`
  const links = ["Open Cas Refund's payment in Stripe", "Open Cas Refund's invoice in Stripe"]

  for (const member of [page, door]) {
    await member.setViewportSize({ width: 390, height: 844 })
    await gotoHydrated(member, url)
    for (const name of ['Attendee', 'Ticket', 'Status', 'Registered on', 'Actions'])
      await expect(member.getByRole('columnheader', { name, exact: true })).toBeAttached()
    const row = member.getByRole('row', { name: /^Cas Refund/ })
    const [who, ticket, status, registered] = await row.getByRole('cell').all()
    if (!who || !ticket || !status || !registered) throw new Error('A cell is missing')
    await expect(who).toHaveAccessibleName(`Cas Refund Email ${cas.email}`)
    await expect(ticket).toHaveAccessibleName('General admission Price €121.00')
    await expect(ticket.locator('[data-slot="ticket-swatch"]')).toHaveAttribute(
      'data-look',
      'ember',
    )
    await expect(status).toContainText(/Cancelled.*Claimed.*Payment Needs refund/)
    await expect(status).toContainText('Check that a credit note was issued')
    await expect(registered).toHaveText(/^Registered on .*GMT\+9$/)
    await expect(registered.getByText('Registered on')).toBeVisible()
    for (const name of links)
      await expect(row.getByRole('link', { name })).toHaveCount(member === page ? 1 : 0)
    await expect(member.getByRole('button', { name: 'Check in Ada Attendee' })).toBeVisible()
  }
  await showAttendees(page)
  await shot('owner-on-a-phone')
  await showAttendees(door)
  await shot('staff-on-a-phone', door)
  await door.close()
})

test('an owner sees zero of zero checked in before anyone registers', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)

  await expect(page.getByRole('status')).toHaveText('0 of 0 checked in')
  await expect(page.getByText('Nobody has registered yet.')).toBeVisible()
  await showAttendees(page)
  await shot('empty')
})

test('a second open attendee list shows a Check-in and its Undo within ten seconds, without a reload', {
  tag: '@motion',
}, async ({ page, browser, request }) => {
  const staff = await signInPage(page, 'Sam Staff')
  const door = await browser.newPage()
  const owner = await signInPage(door, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  await register(await signedInPerson(request, 'Bo Attendee'), slug)
  const shot = screenshots(page)
  const url = `/orgs/${org.slug}/events/${slug}/attendees`

  // The door's list loads in real time, then its clock waits for the test to move it.
  const pauseDoor = async () => door.clock.pauseAt(await door.evaluate(() => Date.now() + 1000))
  await door.clock.install()
  await gotoHydrated(door, url)
  await door.getByLabel('Attendance').selectOption({ label: 'Not checked in' })
  const doorSeats = door.getByRole('row').filter({ has: door.getByRole('cell') })
  const doorTotals = door.getByRole('status')
  await expect(doorSeats).toHaveCount(2)
  await expect(doorTotals).toHaveText('0 of 2 checked in')
  await pauseDoor()
  await showAttendees(door)
  await shot('second-list', door)

  await gotoHydrated(page, url)
  await page.getByRole('button', { name: 'Check in Ada Attendee' }).click()
  await expect(page.getByRole('status')).toHaveText('1 of 2 checked in')
  await expect(doorTotals).toHaveText('0 of 2 checked in')

  await door.clock.runFor(10_000)
  await door.clock.resume()
  await expect(doorTotals).toHaveText('1 of 2 checked in')
  await expect(doorSeats).toHaveCount(1)
  await expect(doorSeats).toContainText('Bo Attendee')
  await shot('admitted', door)

  await pauseDoor()
  await page.getByRole('button', { name: "Undo Ada Attendee's check-in" }).click()
  await expect(page.getByRole('status')).toHaveText('0 of 2 checked in')

  await door.clock.runFor(10_000)
  await door.clock.resume()
  await expect(doorTotals).toHaveText('0 of 2 checked in')
  await expect(doorSeats).toHaveCount(2)
  await shot('undone', door)
  await door.close()
})
