import type { APIRequestContext, Page } from '@playwright/test'
import {
  addTicketType,
  arrangePendingCheckout,
  createEvent,
  createOrg,
  newEmail,
  password,
  priceTicketTypes,
  publishEvent,
  register,
  signedInPerson,
} from './arrange'
import { chooseTickets, panel, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { fitsViewport, isOnOneLine, settled } from './layout'
import { codeFor } from './mailpit'
import { gotoHydrated, savesWithPassword, setOwnClientIp } from './session'
import { screenshots } from './shots'

const phone = { width: 390, height: 844 }

/** Tech Summit with free General admission, and Standard and Gold at €95 each. */
async function summit(request: APIRequestContext, event: { namedTickets?: boolean } = {}) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', ...event })
  for (const name of ['Standard', 'Gold']) {
    await addTicketType(owner, org, slug, { name, priceCents: 0, vatRateBp: 0 })
  }
  await publishEvent(owner, org, slug)
  for (const name of ['Standard', 'Gold']) await priceTicketTypes(slug, 9500, name)
  return slug
}

const button = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true })
const heading = (page: Page, name: string) => panel(page).getByRole('heading', { name })
const email = (page: Page) => panel(page).getByLabel('Email')
const code = (page: Page) => panel(page).getByLabel('6-digit code')
const alert = (page: Page) => panel(page).getByRole('alert')
const signedInAs = (page: Page, name: string) =>
  page.getByRole('banner').getByRole('button', { name })

/** Signed out, chooses one ticket of each of `types` and goes on to how to continue. */
async function chooseSignedOut(page: Page, slug: string, types: string[], total: string) {
  await setOwnClientIp(page)
  await gotoHydrated(page, `/events/${slug}`)
  const open = page.getByRole('button', { name: 'Get ticket' })
  if (await open.isVisible()) await open.click()
  for (const type of types) await chooseTickets(page, type, 1)
  // On a phone, opening the sheet chose one of the ticket in front.
  if (!types.includes('General admission')) await chooseTickets(page, 'General admission', 0)
  await button(page, `Continue · ${total}`).click()
  await expect(heading(page, 'How do you want to continue?')).toBeFocused()
}

/** Fills in a wrong code, then the one sent to `address`. */
async function correctCode(page: Page, address: string, shot: ReturnType<typeof screenshots>) {
  await expect(code(page)).toHaveAttribute('autocomplete', 'one-time-code')
  const sent = await codeFor(address)
  await code(page).fill(sent === '000000' ? '111111' : '000000')
  await button(page, 'Continue').click()
  await expect(alert(page)).toContainText('That code is incorrect or has expired.')
  await fitsViewport(page)
  await shot('wrong-code')
  await code(page).fill(sent)
  await button(page, 'Continue').click()
}

test('a visitor continues as a guest on a phone, goes back a step at a time and keeps their tickets', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const guest = newEmail()
  const shot = screenshots(page)
  await page.setViewportSize(phone)
  await chooseSignedOut(page, slug, ['General admission', 'Standard', 'Gold'], '€190.00')
  await expect(panel(page).locator('[data-slot=button][data-variant=default]')).toHaveText([
    'Continue as guest',
  ])
  await fitsViewport(page)
  await settled(page)
  await shot('how-to-continue')

  await button(page, 'Continue as guest').click()
  await expect(heading(page, 'Where should we send your tickets?')).toBeFocused()
  await expect(
    panel(page).getByText('No password needed. Use the same email later to see your tickets.'),
  ).toBeVisible()
  await email(page).fill(guest)
  await fitsViewport(page)
  await shot('guest-email')

  await button(page, 'Back').click()
  await expect(heading(page, 'How do you want to continue?')).toBeFocused()
  await button(page, 'Back').click()
  await expect(heading(page, 'Tickets')).toBeFocused()
  for (const type of ['General admission', 'Standard', 'Gold']) {
    await expect(quantityOf(panel(page), type)).toHaveText('1')
  }
  await button(page, 'Continue · €190.00').click()
  await button(page, 'Sign up').click()
  await expect(email(page)).toHaveValue(guest)
  await button(page, 'Back').click()
  await button(page, 'Continue as guest').click()
  await expect(email(page)).toHaveValue(guest)

  await button(page, 'Email me a code').click()
  await expect(heading(page, 'Check your email')).toBeFocused()
  await button(page, 'Back').click()
  await expect(heading(page, 'Where should we send your tickets?')).toBeFocused()
  await expect(email(page)).toHaveValue(guest)
  await button(page, 'Email me a code').click()
  await correctCode(page, guest, shot)

  await expect(heading(page, 'Almost done')).toBeFocused()
  await expect(panel(page).getByText('1 × General admission, 1 × Standard, 1 × Gold')).toBeVisible()
  await isOnOneLine(panel(page).getByText('€190.00', { exact: true }))
  await expect(button(page, 'Pay €190.00')).toBeEnabled()
  await fitsViewport(page)
  await settled(page)
  await shot('almost-done')
  await page.keyboard.press('Escape')
  await expect(signedInAs(page, guest.slice(0, guest.indexOf('@')))).toBeVisible()
})

test('a Person signs in with their password while buying, after a wrong one', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const person = await signedInPerson(request, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(phone)
  await chooseSignedOut(page, slug, ['Standard'], '€95.00')
  await button(page, 'Sign in').click()
  await expect(heading(page, 'Sign in')).toBeFocused()
  await expect(email(page)).toHaveAttribute('autocomplete', 'username')
  const secret = panel(page).getByLabel('Password')
  await expect(secret).toHaveAttribute('autocomplete', 'current-password')
  await email(page).fill(person.email)
  await secret.fill('not the password')
  await button(page, 'Sign in').click()
  await expect(alert(page)).toContainText('Incorrect email or password.')
  await fitsViewport(page)
  await settled(page)
  await shot('wrong-password')

  await button(page, 'Email me a code instead').click()
  await expect(email(page)).toHaveValue(person.email)
  await shot('code-instead')
  await button(page, 'Back').click()
  await expect(email(page)).toHaveValue(person.email)
  await expect(alert(page)).toHaveCount(0)
  await secret.fill(password)
  await button(page, 'Sign in').click()

  await expect(heading(page, 'Almost done')).toBeFocused()
  await expect(panel(page).getByText('1 × Standard')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(signedInAs(page, 'Ada King')).toBeVisible()
  await settled(page)
  await shot('signed-in')
})

test('a Person signs in with a code instead of their password while buying', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const person = await signedInPerson(request, 'Ada King')
  const shot = screenshots(page)
  await chooseSignedOut(page, slug, ['Gold'], '€95.00')
  await button(page, 'Sign in').click()
  await email(page).fill(person.email)
  await button(page, 'Email me a code instead').click()
  await button(page, 'Email me a code').click()
  await correctCode(page, person.email, shot)
  await expect(heading(page, 'Almost done')).toBeFocused()
  await expect(panel(page).getByText('1 × Gold')).toBeVisible()
  await expect(signedInAs(page, 'Ada King')).toBeVisible()
  await panel(page).scrollIntoViewIfNeeded()
  await settled(page)
  await shot('signed-in')
})

test('a Person who forgot their password while buying can reset it, with the Event to go back to', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const shot = screenshots(page)
  await chooseSignedOut(page, slug, ['Gold'], '€95.00')
  await button(page, 'Sign in').click()
  await panel(page).getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  await expect(page).toHaveURL(`/forgot-password?redirect=${encodeURIComponent(`/events/${slug}`)}`)
  await shot('reset-password')
})

for (const { choice, namedTickets } of [
  { choice: 'a password', namedTickets: true },
  { choice: 'no password', namedTickets: false },
]) {
  const tickets = namedTickets ? 'named' : 'unnamed'
  test(`a visitor signs up with ${choice} while buying ${tickets} tickets and goes on`, async ({
    page,
    request,
  }) => {
    const slug = await summit(request, { namedTickets })
    const address = newEmail()
    const shot = screenshots(page)
    if (choice === 'a password') await page.setViewportSize(phone)
    await chooseSignedOut(page, slug, ['Standard'], '€95.00')
    await button(page, 'Sign up').click()
    await expect(heading(page, 'Create your account')).toBeFocused()
    await email(page).fill(address)
    await settled(page)
    await shot('sign-up')
    await button(page, 'Email me a code').click()
    await correctCode(page, address, shot)

    await expect(heading(page, 'Finish your account')).toBeFocused()
    await savesWithPassword(panel(page), address)
    await fitsViewport(page)
    await panel(page).scrollIntoViewIfNeeded()
    await settled(page)
    await shot('name-and-password')
    // Already signed in, so back is the tickets, and the account still waits after them.
    await button(page, 'Back').click()
    await expect(heading(page, 'Tickets')).toBeFocused()
    await expect(quantityOf(panel(page), 'Standard')).toHaveText('1')
    await button(page, 'Continue · €95.00').click()
    await expect(heading(page, 'Finish your account')).toBeFocused()
    await panel(page).getByLabel('Name').fill('Grace Hopper')
    if (choice === 'a password') {
      await panel(page).getByLabel('Password').fill(password)
      await button(page, 'Save and continue').click()
    } else {
      await button(page, 'Not now').click()
    }

    await expect(heading(page, namedTickets ? "Who's coming?" : 'Almost done')).toBeFocused()
    if (namedTickets) {
      const ticket = page.getByRole('group', { name: 'Ticket 1 · Standard' })
      await expect(ticket.getByLabel('Name')).toHaveValue('Grace Hopper')
      await expect(ticket.getByLabel('Email')).toHaveValue(address)
    }
    await expect(button(page, 'Pay €95.00')).toBeEnabled()
    await settled(page)
    await shot('after-signing-up')
    if (choice === 'a password') await page.keyboard.press('Escape')
    await expect(signedInAs(page, 'Grace Hopper')).toBeVisible()
  })
}

test('a Person who turns out to be registered sees it, and keeps the free ticket they chose', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const person = await signedInPerson(request, 'Ada King')
  await register(person, slug)
  const shot = screenshots(page)
  await chooseSignedOut(page, slug, ['General admission', 'Gold'], '€95.00')
  await button(page, 'Sign in').click()
  await email(page).fill(person.email)
  await panel(page).getByLabel('Password').fill(password)
  await button(page, 'Sign in').click()

  await expect(heading(page, 'Tickets')).toBeFocused()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await expect(quantityOf(panel(page), 'General admission')).toHaveText('1')
  await expect(quantityOf(panel(page), 'Gold')).toHaveCount(0)
  await expect(button(page, 'Get more tickets')).toBeEnabled()
  await panel(page).scrollIntoViewIfNeeded()
  await settled(page)
  await shot('already-registered')
})

test('a Person who turns out to have an unfinished payment sees it, also when they sign up', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const person = await signedInPerson(request, 'Ada King')
  await arrangePendingCheckout(person, slug, 9500)
  const shot = screenshots(page)
  await chooseSignedOut(page, slug, ['Standard'], '€95.00')
  await button(page, 'Sign up').click()
  await email(page).fill(person.email)
  await button(page, 'Email me a code').click()
  await code(page).fill(await codeFor(person.email))
  await button(page, 'Continue').click()

  // They have a password, so there is no account to finish.
  await expect(heading(page, 'Tickets')).toBeFocused()
  await expect(panel(page).getByText('Payment in progress')).toBeVisible()
  await expect(button(page, 'Pay again')).toBeVisible()
  await panel(page).scrollIntoViewIfNeeded()
  await settled(page)
  await shot('unfinished-payment')
})
