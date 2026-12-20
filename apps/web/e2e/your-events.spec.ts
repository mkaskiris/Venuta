import {
  endEvent,
  newEmail,
  password,
  publishedEvent,
  recordPayment,
  register,
  registerAsSold,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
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
  await endEvent(slug)
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  const link = page.getByRole('link', { name: 'Your Events' })
  await expect(link).toBeVisible()
  await shot('home')
  await link.click()
  await expect(page.getByText('Megaron', { exact: false })).toBeVisible()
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
