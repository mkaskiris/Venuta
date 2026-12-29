import type { Page } from '@playwright/test'
import {
  arrangePendingCheckout,
  endEvent,
  newEmail,
  priceTicketTypes,
  publishedEvent,
  register,
  signedInPerson,
  signInPage,
  summit,
} from './arrange'
import { chooseTickets, motionOnClick, oneLess, oneMore, panel, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { fitsViewport, isOnOneLine, settled } from './layout'
import { gotoHydrated, refocus } from './session'
import { screenshots } from './shots'

const desktop = { width: 1280, height: 900 }
const phone = { width: 390, height: 844 }

const button = (page: Page, name: string | RegExp) => panel(page).getByRole('button', { name })
const heading = (page: Page, name: string) => panel(page).getByRole('heading', { name })
const fields = (page: Page, ticket: number, type: string) =>
  page.getByRole('group', { name: `Ticket ${ticket} · ${type}` })
const front = (page: Page) =>
  page
    .locator('[data-slot=ticket-stack]')
    .filter({ visible: true })
    .last()
    .locator('.ticket-slot[data-position="0"]')
const badge = (page: Page) => front(page).locator('[data-slot=ticket-quantity]')
const bar = (page: Page) => page.locator('[data-slot=ticket-bar]')

test('a Buyer mixes Ticket Types up to ten tickets, and never more than are left', async ({
  page,
  request,
}) => {
  const { slug } = await summit(request, {
    types: { Standard: { priceCents: 3500 }, Gold: { priceCents: 6000, capacity: 2 } },
  })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)

  await expect(button(page, 'Choose your tickets')).toBeDisabled()
  await expect(oneLess(page, 'Gold')).toBeDisabled()
  await shot('nothing-chosen')
  await chooseTickets(page, 'Gold', 2)
  await expect(oneMore(page, 'Gold')).toBeDisabled()
  await expect(oneMore(page, 'Standard')).toBeEnabled()
  await chooseTickets(page, 'Standard', 8)
  await expect(oneMore(page, 'Standard')).toBeDisabled()
  await expect(oneMore(page, 'General admission')).toBeDisabled()
  await expect(button(page, 'Pay €400.00')).toBeEnabled()
  await expect(panel(page).getByRole('status')).toHaveText('10 tickets, €400.00')
  await shot('ten-tickets')
  // Whoever pressed plus until it stopped can still go on by keyboard.
  await expect(oneMore(page, 'Standard')).toBeFocused()
  await oneLess(page, 'Standard').click()
  await expect(oneMore(page, 'Gold')).toBeDisabled()
  await expect(oneMore(page, 'General admission')).toBeEnabled()

  // Enter on a Ticket Type only looks at it, though this step's button already pays.
  await chooseTickets(page, 'Standard', 0)
  await chooseTickets(page, 'Gold', 0)
  await expect(panel(page).getByRole('status')).toHaveText('Choose your tickets')
  await chooseTickets(page, 'General admission', 1)
  const orders: string[] = []
  page.on('request', (sent) => {
    if (sent.url().includes('event/register')) orders.push(sent.url())
  })
  await panel(page).getByRole('radio', { name: 'General admission' }).press('Enter')
  await panel(page).getByRole('radio', { name: 'General admission' }).press('ArrowDown')
  await expect(front(page).getByRole('radio', { name: /^Standard/ })).toBeChecked()
  expect(orders).toEqual([])
})

test('adding a ticket brings it to the front with its count, and another one bounces it', {
  tag: '@motion',
}, async ({ page, request }) => {
  const { slug } = await summit(request)
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)
  await expect(badge(page)).toHaveCount(0)

  expect(await motionOnClick(oneMore(page, 'Gold'))).toMatchObject({
    Gold: {
      animations: ['ticket-pull'],
      canTransition: 'opacity',
    },
  })
  await expect(front(page).getByRole('radio', { name: /^Gold/ })).toBeChecked()
  await expect(badge(page)).toHaveText('×1')
  // Quick presses: the bounce joins a pull that is still under way.
  expect(await motionOnClick(oneMore(page, 'Gold'))).toMatchObject({
    Gold: {
      animations: ['ticket-pull', 'ticket-bump'],
      canTransition: 'opacity',
    },
  })
  await settled(page)
  await expect(badge(page)).toHaveText('×2')
  await shot('two-gold')
  expect(await motionOnClick(oneMore(page, 'Gold'))).toMatchObject({
    Gold: {
      animations: ['ticket-bump'],
      canTransition: 'opacity',
    },
  })
  await settled(page)
  await expect(page.locator('main [data-bumped]')).toHaveCount(0)

  await oneMore(page, 'Standard').click()
  await expect(badge(page)).toHaveText('×1')
  await expect(page.locator('main').getByText('×3', { exact: true })).toHaveCount(0)
  await settled(page)
  await shot('standard-in-front')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await motionOnClick(oneMore(page, 'Standard'))).toMatchObject({
    Standard: { animations: [] },
  })
  await expect(badge(page)).toHaveText('×2')
})

test('a Buyer names mixed tickets, goes back for another and keeps what they typed', async ({
  page,
  request,
}) => {
  const { slug } = await summit(request, { namedTickets: true })
  const ada = await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)

  await chooseTickets(page, 'Standard', 1)
  await chooseTickets(page, 'Gold', 1)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await button(page, 'Continue · €95.00').click()
  await expect(heading(page, "Who's coming?")).toBeFocused()
  await expect(panel(page).getByText('1 × Standard, 1 × Gold')).toBeVisible()
  // The open ticket is Standard's, though Gold was added last.
  await expect(front(page).getByRole('radio', { name: /^Standard/ })).toBeChecked()
  await expect(front(page)).toContainText('Ada King')
  await shot('who-is-coming')

  await button(page, /^Ticket 2/).click()
  await expect(front(page).getByRole('radio', { name: /^Gold/ })).toBeChecked()
  await expect(front(page)).not.toContainText('Ada King')
  await fields(page, 2, 'Gold').getByLabel('Name').pressSequentially('Grace')
  await expect(front(page)).toContainText('Grace')
  const guest = newEmail()
  await fields(page, 2, 'Gold').getByLabel('Email').fill(guest)
  await shot('name-on-the-ticket')

  await button(page, 'Pay €95.00').click()
  const accept = page.getByRole('checkbox', { name: /terms/ })
  await expect(accept).toBeFocused()
  await expect(accept).toHaveAccessibleDescription('Accept the terms to continue.')
  await expect(page.getByRole('checkbox', { name: 'I need an invoice' })).toBeVisible()
  await shot('terms-missing')

  // General admission is listed first, so its ticket comes before the ones already filled in.
  await button(page, 'Back').click()
  await expect(heading(page, 'Tickets')).toBeFocused()
  await chooseTickets(page, 'General admission', 1)
  await button(page, 'Continue · €95.00').click()
  await button(page, /^Ticket 1/).click()
  await expect(fields(page, 1, 'General admission').getByLabel('Name')).toHaveValue('')
  await button(page, /^Ada King Standard/).click()
  await expect(fields(page, 2, 'Standard').getByLabel('Email')).toHaveValue(ada.email)
  await button(page, /^Grace Gold/).click()
  await expect(fields(page, 3, 'Gold').getByLabel('Email')).toHaveValue(guest)
  await shot('kept-after-back')

  await button(page, 'Back').click()
  await chooseTickets(page, 'General admission', 0)
  await chooseTickets(page, 'Standard', 0)
  await button(page, 'Continue · €60.00').click()
  await expect(fields(page, 1, 'Gold').getByLabel('Name')).toHaveValue('Grace')
})

test('a Buyer is taken back to the Ticket Type that sold out, and keeps the rest', async ({
  page,
  request,
}) => {
  const { slug } = await summit(request, {
    namedTickets: true,
    capacity: 1,
    types: { VIP: { priceCents: 0 } },
  })
  const first = await signedInPerson(request, 'First')
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(phone)
  await gotoHydrated(page, `/events/${slug}`)
  await bar(page).getByRole('button', { name: 'Get ticket' }).click()
  await chooseTickets(page, 'VIP', 1)
  await button(page, 'Continue · Free').click()
  await button(page, /^Ticket 2/).click()
  const guest = newEmail()
  await fields(page, 2, 'VIP').getByLabel('Name').fill('Grace Hopper')
  await fields(page, 2, 'VIP').getByLabel('Email').fill(guest)

  await register(first, slug, [{ name: 'First', email: first.email }])
  await button(page, 'Register').click()
  await expect(heading(page, 'Tickets')).toBeFocused()
  await expect(page.getByRole('alert')).toContainText('General admission')
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  const row = panel(page).getByRole('listitem').filter({ hasText: 'General admission' })
  await expect(row).toContainText('Sold out')
  await expect(oneMore(page, 'General admission')).toHaveCount(0)
  await expect(quantityOf(page, 'VIP')).toHaveText('1')
  await shot('sold-out-meanwhile')

  await button(page, 'Continue · Free').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(fields(page, 1, 'VIP').getByLabel('Name')).toHaveValue('Grace Hopper')
  await expect(fields(page, 1, 'VIP').getByLabel('Email')).toHaveValue(guest)
  await button(page, 'Register').click()
  await expect(panel(page).getByText('View your tickets')).toBeVisible()
})

test('a Buyer sees which price changed when it stops their Order, and keeps the names', async ({
  page,
  request,
}) => {
  const { slug } = await summit(request, { namedTickets: true, types: {} })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)
  await button(page, 'Continue · Free').click()
  await fields(page, 1, 'General admission').getByLabel('Name').fill('Ada Lovelace')

  await priceTicketTypes(slug, 12100)
  await button(page, 'Register').click()
  await expect(heading(page, 'Tickets')).toBeFocused()
  await expect(page.getByRole('alert')).toHaveText(
    'The price of General admission changed to €121.00.',
  )
  await expect(panel(page).getByRole('status')).toHaveText('1 ticket, €121.00')
  await shot('price-changed')
  await button(page, 'Continue · €121.00').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(fields(page, 1, 'General admission').getByLabel('Name')).toHaveValue('Ada Lovelace')
  await expect(page.getByRole('checkbox', { name: /terms/ })).toBeVisible()
})

test('a sold-out Ticket Type can be looked at but not added, and a sold-out Event says so', async ({
  page,
  request,
}) => {
  const { owner, slug } = await summit(request, { capacity: 1, types: { VIP: { priceCents: 0 } } })
  await register(owner, slug)
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)

  await panel(page).getByText('General admission', { exact: true }).click()
  await expect(front(page).getByRole('radio', { name: /^General admission/ })).toBeChecked()
  await expect(front(page).getByText('Sold out')).toBeVisible()
  await expect(oneMore(page, 'General admission')).toHaveCount(0)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await shot(`one-sold-out-${colorScheme}`)
  }

  const full = await publishedEvent(request, { title: 'Full Summit', capacity: 1 })
  await register(owner, full)
  await gotoHydrated(page, `/events/${full}`)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(button(page, 'Sold out')).toBeDisabled()
    await shot(`all-sold-out-${colorScheme}`)
  }
  await page.setViewportSize(phone)
  await settled(page)
  await expect(bar(page).getByRole('button', { name: 'Sold out' })).toBeDisabled()
  await shot('all-sold-out-phone')
})

test('a registered Person adds a free or paid ticket, and says whether it is for them', async ({
  page,
  request,
}) => {
  const { slug } = await summit(request)
  const person = await signInPage(page, 'Ada King')
  const { email } = person
  await register(person, slug)
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)

  await expect(button(page, 'Choose your tickets')).toBeDisabled()
  await expect(oneMore(page, 'Gold')).toBeEnabled()
  const forMe = page.getByRole('checkbox', { name: /for me$/ })
  await expect(forMe).toHaveCount(0)
  await shot('registered')
  await oneMore(page, 'General admission').click()
  await expect(forMe).toHaveAccessibleName('This ticket is for me')
  await oneMore(page, 'General admission').click()
  await expect(forMe).toHaveAccessibleName('One of these tickets is for me')
  await expect(forMe).not.toBeChecked()
  await expect(page.getByText('Your new tickets stay unnamed.')).toBeVisible()
  await shot('for-me')
  await forMe.check()
  await expect(page.getByText('The first is yours. The rest stay unnamed.')).toBeVisible()
  await button(page, 'Get more tickets').click()
  await expect(quantityOf(page, 'General admission')).toHaveText('0')
  await expect(page.getByRole('alert')).toHaveCount(0)

  await page.getByRole('link', { name: 'View your tickets' }).click()
  const rows = panel(page).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'Your ticket' })).toHaveCount(2)
  await rows.filter({ hasText: 'Unnamed' }).getByRole('button', { name: /^Edit/ }).click()
  await panel(page).getByLabel('Name').fill('Ada King')
  await panel(page).getByLabel('Email').fill(email)
  await panel(page).getByRole('button', { name: 'Save' }).click()
  await expect(rows.filter({ hasText: 'Your ticket' })).toHaveCount(3)
  await shot('named-with-own-email')
})

test('a first Order begun before another tab’s went through is refused, also once the page knows', async ({
  page,
  request,
}) => {
  await page.clock.install()
  const { slug } = await summit(request, { namedTickets: true })
  const person = await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 1)
  await button(page, 'Continue · Free').click()
  await expect(panel(page).getByLabel('Name')).toHaveValue('Ada King')
  await register(person, slug, [{ name: 'Ada King', email: person.email }])

  await refocus(page, 'event/getPublished')
  await button(page, 'Register').click()
  await expect(page.getByRole('alert')).toHaveText(
    'You already have a ticket or an unfinished payment for this Event.',
  )
  await expect(button(page, 'Continue · Free')).toBeEnabled()
  await shot('refused')
  // Now they know, so they can still add one, for whoever they name.
  await button(page, 'Continue · Free').click()
  await panel(page).getByLabel('Name').fill('Grace Hopper')
  await panel(page).getByLabel('Email').fill(newEmail())
  await button(page, 'Get more tickets').click()
  await expect(quantityOf(page, 'General admission')).toHaveText('0')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test.describe('on a 390px phone', () => {
  test.use({ viewport: phone, hasTouch: true })

  test('the main button stays in reach through every step, also above the keyboard', async ({
    page,
    request,
  }) => {
    const { slug } = await summit(request, { namedTickets: true })
    await signInPage(page, 'Ada King')
    const shot = screenshots(page)
    await gotoHydrated(page, `/events/${slug}`)
    await bar(page).getByRole('button', { name: 'Get ticket' }).click()
    await chooseTickets(page, 'Standard', 3)
    const sheet = page.getByRole('dialog', { name: 'Tickets' })
    await settled(page)
    await expect(sheet.locator('[data-slot=ticket-stack]')).toBeInViewport({ ratio: 1 })
    await expect(badge(page)).toHaveText('×3')
    await expect(button(page, /^Continue/)).toBeInViewport({ ratio: 1 })
    await shot('choose')

    await button(page, /^Continue/).click()
    await expect(sheet.locator('[data-slot=ticket-stack]')).toBeInViewport({ ratio: 1 })
    await expect(button(page, /^Pay/)).toBeInViewport({ ratio: 1 })
    // Even on the small ticket the name isn't cut short.
    const named = front(page).getByText('Ada King')
    expect(await named.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await fitsViewport(page)
    await shot('who-is-coming')

    // Playwright has no on-screen keyboard. A phone's covers the page and shrinks only this.
    const keyboard = 336
    await page.evaluate((height) => {
      const visible = window.visualViewport
      if (!visible) throw new Error('No visual viewport')
      Object.defineProperty(visible, 'height', { configurable: true, get: () => height })
      visible.dispatchEvent(new Event('resize'))
    }, phone.height - keyboard)
    await button(page, 'Next ticket').click()
    const name = fields(page, 2, 'Standard').getByLabel('Name')
    await expect(name).toBeFocused()
    const pay = await boxOf(button(page, /^Pay/))
    expect(pay.y + pay.height).toBeLessThanOrEqual(phone.height - keyboard)
    const field = await boxOf(name)
    expect(field.y + field.height).toBeLessThanOrEqual(pay.y)
    expect((await boxOf(sheet)).y).toBeGreaterThanOrEqual(0)
    await shot('above-the-keyboard')

    await page.evaluate(() => {
      const visible = window.visualViewport
      if (!visible) throw new Error('No visual viewport')
      Reflect.deleteProperty(visible, 'height')
      visible.dispatchEvent(new Event('resize'))
    })
    const box = await boxOf(sheet)
    expect(box.y + box.height).toBe(phone.height)
  })

  test('the total stays on one line beside three Ticket Types', async ({ page, request }) => {
    const { slug } = await summit(request, {
      namedTickets: true,
      types: { Standard: { priceCents: 9500 }, Gold: { priceCents: 9500 } },
    })
    await signInPage(page, 'Ada King')
    const shot = screenshots(page)
    await gotoHydrated(page, `/events/${slug}`)
    await bar(page).getByRole('button', { name: 'Get ticket' }).click()
    for (const name of ['General admission', 'Standard', 'Gold']) await chooseTickets(page, name, 1)
    await button(page, 'Continue · €190.00').click()
    await isOnOneLine(panel(page).getByText('€190.00', { exact: true }))
    await shot('who-is-coming')
  })

  test('the bar says when a payment is unfinished', async ({ page, request }) => {
    const { slug } = await summit(request)
    await arrangePendingCheckout(await signInPage(page, 'Ada King'), slug, 3500)
    const shot = screenshots(page)
    await gotoHydrated(page, `/events/${slug}`)
    await expect(bar(page)).toContainText('Payment in progress')
    await shot('unfinished-payment')
    await bar(page).getByRole('button', { name: 'See tickets' }).click()
    await expect(button(page, 'Pay again')).toBeInViewport({ ratio: 1 })
    await expect(panel(page).getByRole('status')).toBeEmpty()
    await expect(panel(page).getByRole('group')).toHaveCount(0)
    // Opening the sheet chose nothing.
    await expect(page.locator('[data-bumped]')).toHaveCount(0)
  })

  test('the bar says when the visitor is registered, and that registration closed', async ({
    page,
    request,
  }) => {
    const { slug } = await summit(request)
    await register(await signInPage(page, 'Ada King'), slug)
    const shot = screenshots(page)
    await gotoHydrated(page, `/events/${slug}`)
    await expect(bar(page)).toContainText("You're registered")
    await expect(bar(page).getByRole('button', { name: 'See tickets' })).toBeVisible()
    await shot('registered')

    await endEvent(slug)
    await gotoHydrated(page, `/events/${slug}`)
    await expect(bar(page)).toContainText('Registration closed')
    await expect(bar(page)).toContainText("You're registered")
    await expect(bar(page).getByRole('button')).toHaveCount(0)
    await expect(panel(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^One more/ })).toHaveCount(0)
    await shot('closed')
  })
})
