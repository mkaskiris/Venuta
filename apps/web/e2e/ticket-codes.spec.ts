import {
  createEvent,
  createOrg,
  newEmail,
  password,
  personWithPassword,
  publishEvent,
  register,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo, mailpitUrl, messagesTo } from './mailpit'
import { scan } from './scan'
import { gotoHydrated, signIn } from './session'
import { screenshots } from './shots'
import { qrCode } from './stack'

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
  const withCode = tickets.getByRole('button', { name: /Show QR code/ })
  /** Presses the nth ticket with a code and reads the code that shows. */
  async function codeOf(nth: number, name: string) {
    await withCode.nth(nth).click()
    await expect(qrCode(page)).toHaveAccessibleName(name)
    return scan(qrCode(page))
  }
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(page.getByText('Megaron')).toBeVisible()
  await expect(page.getByText(/May 20, 2099.*9:00 AM GMT\+3/)).toBeVisible()
  await expect(withCode).toHaveCount(3)
  const original = [
    await codeOf(0, 'QR code for ticket 1: General admission, Your ticket'),
    await codeOf(1, 'QR code for ticket 2: General admission, Unnamed'),
    await codeOf(2, 'QR code for ticket 3: General admission, Unnamed'),
  ]
  expect(new Set(original).size).toBe(3)
  await expect(tickets).toContainText('Staff can also find a ticket by name.')
  await shot('codes')

  const unnamed = tickets.getByRole('listitem').filter({ hasText: 'Unnamed' }).first()
  await unnamed.getByRole('button', { name: /Edit the details/ }).click()
  const guest = newEmail()
  await unnamed.getByLabel('Name').fill('Grace Hopper')
  await unnamed.getByLabel('Email').fill(guest)
  await unnamed.getByRole('button', { name: 'Save' }).click()
  await expect(tickets.getByRole('listitem').filter({ hasText: 'Grace Hopper' })).toBeVisible()
  const namedToken = await codeOf(1, 'QR code for ticket 2: General admission, Grace Hopper')
  expect(original).not.toContain(namedToken)
  await shot('named')

  const inbox = await page.context().newPage()
  async function emailCode(subject: string, link: string) {
    const email = await emailTo(guest, subject)
    expect(email.Inline.map((part) => part.ContentType)).toEqual(['image/png'])
    await inbox.goto(`${mailpitUrl}/view/${email.ID}.html`)
    await expect(inbox.getByRole('link', { name: link })).toHaveAttribute(
      'href',
      new RegExp(`/my-tickets[?]event=${slug}$`),
    )
    return scan(inbox.getByRole('img', { name: /^QR code/ }))
  }
  expect(
    await emailCode('got you a ticket for Tech Summit', 'Sign in with this email address'),
  ).toBe(namedToken)
  await shot('assignment-email', inbox)

  // Signing up with the named address claims the ticket.
  await personWithPassword(request, 'Grace Hopper', guest)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  const claimed = tickets.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await expect(claimed.getByText('Claimed', { exact: true })).toBeVisible()
  await expect(withCode).toHaveCount(2)
  await expect(claimed.getByRole('button', { name: /QR code/ })).toHaveCount(0)
  await expect(claimed).toContainText("Only Grace Hopper can show this ticket's QR code.")
  await claimed.scrollIntoViewIfNeeded()
  await shot('claimed')

  await page.getByRole('button', { name: 'Ada King' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('link', { name: 'Sign in' }).click()
  await signIn(page, guest, password)
  await expect(page.getByRole('button', { name: 'Grace Hopper' })).toBeVisible()
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(withCode).toHaveCount(1)
  const claimedToken = await codeOf(0, 'QR code: General admission, Your ticket')
  // The number is only for telling the Buyer's tickets apart.
  await expect(tickets.getByText(/^Ticket \d/)).toHaveCount(0)
  expect(claimedToken).not.toBe(namedToken)
  await shot('claimant-code')
  expect(await emailCode('Your new ticket code for Tech Summit', 'View your ticket')).toBe(
    claimedToken,
  )
  await shot('claim-email', inbox)
  expect(await messagesTo(guest, 'Tech Summit')).toHaveLength(2)
})
