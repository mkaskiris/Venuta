import type { Locator } from '@playwright/test'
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
import { gotoHydrated, signIn } from './session'
import { screenshots } from './shots'

/** What each QR code draws, to tell codes apart without decoding them. */
function drawingsOf(codes: Locator) {
  return codes.locator('path').evaluateAll((paths) => paths.map((path) => path.getAttribute('d')))
}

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
  await gotoHydrated(page, `/events/${slug}`)
  await expect(code('QR code for ticket 1: General admission, Your ticket')).toBeVisible()
  await expect(code('QR code for ticket 2: General admission, Unnamed')).toBeVisible()
  await expect(code('QR code for ticket 3: General admission, Unnamed')).toBeVisible()
  await expect(codes).toHaveCount(3)
  const [, unnamedDrawing] = await drawingsOf(codes)
  expect(new Set(await drawingsOf(codes)).size).toBe(3)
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
  const [namedDrawing] = await drawingsOf(guestCode)
  expect(namedDrawing).not.toBe(unnamedDrawing)
  await guestCode.scrollIntoViewIfNeeded()
  await shot('named')

  // Signing up with the named address claims the ticket.
  await signedInPerson(request, 'Grace Hopper', undefined, guest)
  await gotoHydrated(page, `/events/${slug}`)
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
  await gotoHydrated(page, `/events/${slug}`)
  const own = code('QR code for ticket 1: General admission, Your ticket')
  await expect(own).toBeVisible()
  await expect(codes).toHaveCount(1)
  const [claimedDrawing] = await drawingsOf(own)
  expect(claimedDrawing).not.toBe(namedDrawing)
  await own.scrollIntoViewIfNeeded()
  await shot('claimant-code')
})
