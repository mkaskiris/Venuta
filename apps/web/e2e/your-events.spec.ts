import {
  arrangePendingCheckout,
  cancelEvent,
  checkIn,
  createEvent,
  createOrg,
  endEvent,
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
import { emailTo, messagesTo } from './mailpit'
import { gotoHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'

test('a visitor signs in and returns to empty Your Events', async ({ page, request }) => {
  const person = await signedInPerson(request, 'Ada King')
  await setOwnClientIp(page)
  const shot = screenshots(page)
  await gotoHydrated(page, '/your-events')
  await expect(page.getByLabel('Password')).toBeVisible()
  await shot('sign-in')
  await signIn(page, person.email, password)
  await expect(page).toHaveURL('/your-events')
  await expect(page.getByText('No upcoming Events.')).toBeVisible()
  await expect(page.getByText('No past Events.')).toBeVisible()
  await shot('empty')
})

test('an Attendee opens past tickets from home and the account menu', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Design Assembly' })
  const person = await signInPage(page, 'Ada King')
  await register(person, slug)
  await checkIn(person.email)
  await endEvent(slug)
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  const link = page.getByRole('link', { name: 'Your Events' })
  await expect(link).toBeVisible()
  await shot('home')
  await link.click()
  await expect(page.getByText('Megaron', { exact: false })).toBeVisible()
  await expect(page.getByText('Checked in', { exact: true })).toBeVisible()
  await shot('past')
  await page.getByRole('link', { name: 'Design Assembly' }).click()
  await expect(page).toHaveURL(`/your-events/${slug}`)
  await expect(page.getByText('Your ticket', { exact: true })).toBeVisible()
  await shot('tickets')
  await page.getByRole('button', { name: 'Ada King' }).click()
  const menu = page.getByRole('banner').getByRole('link', { name: 'Your Events' })
  await expect(menu).toBeVisible()
  await shot('account')
  await menu.click()
  await expect(page).toHaveURL('/your-events')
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
  await page.getByRole('link', { name: 'Your Events' }).click()
  await expect(page.getByText('Tickets for others')).toBeVisible()
  await shot('upcoming')
  await page.getByRole('link', { name: 'Tech Summit' }).click()
  await expect(page.getByText('Grace Hopper', { exact: false }).first()).toBeVisible()
  await expect(page.getByText('Order 1', { exact: false })).toBeVisible()
  await expect(page.getByRole('link', { name: 'View invoice' })).toHaveAttribute(
    'href',
    /\/registrations\/.+\/invoice/,
  )
  await shot('invoice')
  await page.getByRole('link', { name: 'View the Event' }).click()
  const tickets = page.getByRole('link', { name: 'View your tickets' })
  await expect(tickets).toHaveAttribute('href', `/your-events/${slug}`)
  await expect(page.getByText("You're registered")).toHaveCount(0)
  await shot('event')
})

test('opening Your Events claims a newly named ticket and emails one replacement code', async ({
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
  await gotoHydrated(page, '/your-events')
  await expect(page.getByRole('link', { name: 'Tech Summit' })).toHaveAttribute(
    'href',
    `/your-events/${slug}`,
  )
  await shot('claimed')
  const subject = 'Your new ticket code for Tech Summit'
  expect((await emailTo(email, subject)).Inline).toMatchObject([{ ContentType: 'image/png' }])
  expect(await messagesTo(email, subject)).toHaveLength(1)
})

test('a Buyer opens a pending payment on the Event page', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  const buyer = await signInPage(page, 'Ada King')
  await arrangePendingCheckout(buyer, slug, 12100)
  const shot = screenshots(page)
  await gotoHydrated(page, '/your-events')
  await expect(page.getByText('Payment in progress')).toBeVisible()
  await shot('pending')
  await page.getByRole('link', { name: 'Tech Summit' }).click()
  await expect(page).toHaveURL(`/events/${slug}`)
  await expect(page.getByRole('button', { name: 'Pay again' })).toBeVisible()
  await shot('pay-again')
})

test('an Attendee opens a cancelled Event and finds support without a code or actions', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const attendee = await signInPage(page, 'Ada King')
  await register(attendee, slug)
  await cancelEvent(owner, org, slug)
  const shot = screenshots(page)
  await gotoHydrated(page, '/your-events')
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  await shot('cancelled-event')
  await page.getByRole('link', { name: 'Tech Summit' }).click()
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(page.getByText('Ticket cancelled')).toBeVisible()
  await expect(page.getByRole('link', { name: supportEmail })).toHaveAttribute(
    'href',
    `mailto:${supportEmail}`,
  )
  const tickets = page.getByRole('region', { name: 'Tickets' })
  await expect(tickets.getByRole('img')).toHaveCount(0)
  await expect(tickets.getByRole('button')).toHaveCount(0)
  await shot('cancelled-tickets')
  await page.getByRole('link', { name: 'View the Event' }).click()
  await expect(page.getByRole('link', { name: 'View your tickets' })).toHaveAttribute(
    'href',
    `/your-events/${slug}`,
  )
})
