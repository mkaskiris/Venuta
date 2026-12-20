import {
  createEvent,
  createOrg,
  newEmail,
  password,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo, mailpitUrl, messagesTo } from './mailpit'
import { scan } from './scan'
import { gotoHydrated, signIn } from './session'
import { screenshots } from './shots'

test("a Buyer shows a code per ticket, a new one once a ticket is named, and loses a guest's once claimed", async ({
  page,
  request,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit' })
  await publishEvent(buyer, org, slug)
  await register(buyer, slug, 3)
  const shot = screenshots(page)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  const codes = tickets.getByRole('img', { name: /^QR code for ticket/ })
  const code = (name: string) => tickets.getByRole('img', { name, exact: true })
  await gotoHydrated(page, `/events/${slug}/tickets`)
  await expect(page.getByText('Megaron')).toBeVisible()
  await expect(page.getByText(/May 20, 2099.*9:00 AM GMT\+3/)).toBeVisible()
  await expect(code('QR code for ticket 1: General admission, Your ticket')).toBeVisible()
  await expect(code('QR code for ticket 2: General admission, Unnamed')).toBeVisible()
  await expect(code('QR code for ticket 3: General admission, Unnamed')).toBeVisible()
  await expect(codes).toHaveCount(3)
  const original = await Promise.all((await codes.all()).map(scan))
  expect(new Set(original).size).toBe(3)
  await expect(tickets).toContainText('Staff can also find a ticket by name.')
  await shot('codes')

  const unnamed = tickets.getByRole('listitem').filter({ hasText: 'Unnamed' }).first()
  await unnamed.getByRole('button', { name: /Edit the attendee/ }).click()
  const guest = newEmail()
  await unnamed.getByLabel('Name').fill('Grace Hopper')
  await unnamed.getByLabel('Email').fill(guest)
  await unnamed.getByRole('button', { name: 'Save' }).click()
  const guestCode = code('QR code for ticket 2: General admission, Grace Hopper')
  await expect(guestCode).toBeVisible()
  const namedToken = await scan(guestCode)
  expect(original).not.toContain(namedToken)
  await guestCode.scrollIntoViewIfNeeded()
  await shot('named')

  const inbox = await page.context().newPage()
  async function emailCode(subject: string) {
    const email = await emailTo(guest, subject)
    expect(email.Inline.map((part) => part.ContentType)).toEqual(['image/png'])
    await inbox.goto(`${mailpitUrl}/view/${email.ID}.html`)
    await expect(inbox.getByRole('link', { name: 'View your tickets' })).toHaveAttribute(
      'href',
      new RegExp(`/events/${slug}/tickets$`),
    )
    return scan(inbox.getByRole('img', { name: /^QR code for ticket/ }))
  }
  expect(await emailCode('You have a ticket for Tech Summit')).toBe(namedToken)
  await shot('assignment-email', inbox)

  // Signing up with the named address claims the ticket.
  await signedInPerson(request, 'Grace Hopper', undefined, guest)
  await gotoHydrated(page, `/events/${slug}/tickets`)
  const claimed = tickets.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await expect(claimed.getByText('Claimed', { exact: true })).toBeVisible()
  await expect(codes).toHaveCount(2)
  await expect(claimed.getByRole('img')).toHaveCount(0)
  await claimed.scrollIntoViewIfNeeded()
  await shot('claimed')

  await page.getByRole('button', { name: 'Ada King' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('link', { name: 'Sign in' }).click()
  await signIn(page, guest, password)
  await expect(page.getByRole('button', { name: 'Grace Hopper' })).toBeVisible()
  await gotoHydrated(page, `/events/${slug}/tickets`)
  const own = code('QR code for ticket 1: General admission, Your ticket')
  await expect(own).toBeVisible()
  await expect(codes).toHaveCount(1)
  const claimedToken = await scan(own)
  expect(claimedToken).not.toBe(namedToken)
  await own.scrollIntoViewIfNeeded()
  await shot('claimant-code')
  expect(await emailCode('Your new ticket code for Tech Summit')).toBe(claimedToken)
  await shot('claim-email', inbox)
  expect(await messagesTo(guest, 'Tech Summit')).toHaveLength(2)
})
