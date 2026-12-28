import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addPromoCode,
  addSpeaker,
  arrangePendingCheckout,
  endPromoCode,
  newEmail,
  register,
  setRegistrations,
  signedInPerson,
  signInPage,
  summit,
} from './arrange'
import { chooseTickets, panel } from './buying'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { fitsViewport, isOnOneLine, settled } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const desktop = { width: 1280, height: 900 }

/** Tech Summit with `promoCode`: free General admission, Standard at 35.00 and Supporter at 75.00. */
async function eventWithCode(
  request: APIRequestContext,
  promoCode: Parameters<typeof addPromoCode>[3],
) {
  const { owner, org, slug } = await summit(request, {
    types: { Standard: { priceCents: 3500 }, Supporter: { priceCents: 7500 } },
  })
  await addPromoCode(owner, org, slug, promoCode)
  return slug
}

const row = (page: Page, name: string) =>
  panel(page).getByRole('listitem').filter({ hasText: name })
const button = (page: Page, name: string | RegExp) => panel(page).getByRole('button', { name })
const bar = (page: Page) => page.locator('[data-slot=ticket-bar]')

const field = (page: Page) => panel(page).getByRole('textbox', { name: 'Promo code' })

/** Opens the box and applies `code` with Enter. */
async function typeCode(page: Page, code: string) {
  await button(page, 'Have a promo code?').click()
  await expect(field(page)).toBeFocused()
  await field(page).fill(code)
  await field(page).press('Enter')
}

const free = { kind: 'percentage', bp: 10_000 } as const
const fifthOff = { kind: 'percentage', bp: 2000 } as const

const usedUp = 'GUEST has been used up. Tickets are at the normal price.'

test('a visitor opens the link of a 100% code and registers without a payment page, and an owner sees the ticket', async ({
  page,
  browser,
  request,
}) => {
  const organizer = await (await browser.newContext({ viewport: desktop })).newPage()
  const { owner, org, slug } = await summit(request, {
    organizer: await signInPage(organizer, 'Olive Owner'),
  })
  await addPromoCode(owner, org, slug, { code: 'GUEST', discount: free })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=GUEST`)

  await expect(panel(page).getByText('GUEST · Free tickets')).toBeVisible()
  await expect(row(page, 'Standard').locator('s')).toHaveText('€35.00')
  await expect(row(page, 'Standard')).toContainText('Free, was €35.00')
  await expect(row(page, 'General admission').locator('s')).toHaveCount(0)
  await chooseTickets(page, 'Standard', 1)
  await expect(panel(page).getByRole('status')).toHaveText('1 ticket, Free')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await shot(`free-with-code-${colorScheme}`)
  }

  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await button(page, 'Register').click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}\\?code=GUEST$`))
  await shot('registered')

  await gotoHydrated(organizer, `/orgs/${org.slug}/events/${slug}/promo-codes`)
  await expect(organizer.getByRole('main').getByRole('listitem')).toHaveText([
    /^GUESTWorkingFree1 ticket€0\.00sales/,
  ])
  await shot('sold', organizer)
})

test('a Buyer whose code ran out while choosing is told so, and sees the full price before trying again', async ({
  page,
  request,
}) => {
  const slug = await eventWithCode(request, { code: 'GUEST', discount: free, maxTickets: 1 })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=GUEST`)
  await chooseTickets(page, 'Standard', 1)

  await register(await signedInPerson(request, 'Grace Hopper'), slug, 1, [], false, 'GUEST')

  await button(page, 'Register').click()
  await expect(page.getByRole('alert')).toHaveText(usedUp)
  await expect(row(page, 'Standard')).toContainText('€35.00')
  await expect(row(page, 'Standard').locator('s')).toHaveCount(0)
  await expect(panel(page).getByRole('status')).toHaveText('1 ticket, €35.00')
  await expect(page.getByRole('checkbox', { name: /terms/ })).toBeVisible()
  await shot('code-used-up')
})

test("a Buyer who takes a code's last place sees they're registered, not that the code is used up", async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request)
  await addPromoCode(owner, org, slug, { code: 'GUEST', discount: free, maxTickets: 1 })
  // The page asks for a code only while one works.
  await addPromoCode(owner, org, slug, { code: 'EARLY', discount: fifthOff })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=GUEST`)
  await chooseTickets(page, 'Standard', 1)
  await button(page, 'Register').click()

  const registered = panel(page).getByText("You're registered")
  await expect(registered).toBeVisible()
  await expect(panel(page).getByText(usedUp)).toHaveCount(0)
  await shot('registered-with-the-last-place')

  await gotoHydrated(page, page.url())
  await expect(registered).toBeVisible()
  await expect(panel(page).getByText(usedUp)).toHaveCount(0)

  await typeCode(page, 'guest')
  await expect(page.getByRole('alert')).toHaveText(usedUp)
  await shot('typed-again')
})

test("a Buyer who takes a code's last place for a guest sees their tickets, not that the code is used up", async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request, { namedTickets: true })
  await addPromoCode(owner, org, slug, { code: 'GUEST', discount: free, maxTickets: 1 })
  // The page asks for a code only while one works.
  await addPromoCode(owner, org, slug, { code: 'EARLY', discount: fifthOff })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=GUEST`)
  await chooseTickets(page, 'Standard', 1)
  await button(page, 'Continue · Free').click()
  await panel(page).getByLabel('Name').fill('Grace Hopper')
  await panel(page).getByLabel('Email').fill(newEmail())
  await button(page, 'Register').click()

  const tickets = panel(page).getByRole('link', { name: 'View your tickets' })
  await expect(tickets).toBeVisible()
  await expect(panel(page).getByText("You're registered")).toHaveCount(0)
  await expect(panel(page).getByText(usedUp)).toHaveCount(0)
  await shot('bought-the-last-place-for-a-guest')

  await gotoHydrated(page, page.url())
  await expect(tickets).toBeVisible()
  await expect(panel(page).getByText(usedUp)).toHaveCount(0)

  await typeCode(page, 'guest')
  await expect(page.getByRole('alert')).toHaveText(usedUp)
  await shot('typed-again')
})

test("a guest signed in before a code's last place was used for them sees they're registered, not that the code is used up", async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request, { namedTickets: true })
  await addPromoCode(owner, org, slug, { code: 'GUEST', discount: free, maxTickets: 1 })
  const { email } = await signInPage(page, 'Grace Hopper')
  const buyer = await signedInPerson(request, 'Ada King')
  await register(buyer, slug, [{ name: 'Grace Hopper', email }], [], false, 'GUEST')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=GUEST`)

  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await expect(panel(page).getByText(usedUp)).toHaveCount(0)
  await shot('guest-with-the-last-place')
})

test('a visitor without a ticket who opens the link of a used-up code is told so', async ({
  page,
  request,
}) => {
  const slug = await eventWithCode(request, { code: 'GUEST', discount: free, maxTickets: 1 })
  await register(await signedInPerson(request, 'Grace Hopper'), slug, 1, [], false, 'GUEST')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=GUEST`)

  await expect(panel(page).getByText(usedUp)).toBeVisible()
  await shot('used-up-link')
})

test('a Buyer whose code ran out before they pay again is told so once', async ({
  page,
  request,
}) => {
  const slug = await eventWithCode(request, { code: 'EARLY', discount: fifthOff, maxTickets: 1 })
  const buyer = await signInPage(page, 'Ada King')
  await arrangePendingCheckout(buyer, slug, 2800)
  await register(await signedInPerson(request, 'Grace Hopper'), slug, 1, [], false, 'EARLY')
  // The server refuses only when Stripe expires the Checkout first and another Buyer takes its place.
  await page.route('**/api/rpc/event/startCheckoutAgain', async (route) => {
    await setRegistrations(buyer, slug, { status: 'cancelled', priceCents: 2800 })
    await route.fulfill({
      status: 409,
      json: {
        json: {
          defined: true,
          code: 'PROMO_CODE_USED_UP',
          status: 409,
          message: 'EARLY has been used up. Tickets are at the normal price.',
        },
      },
    })
  })
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=EARLY`)

  await expect(button(page, 'Pay again')).toBeVisible()
  await expect(panel(page).getByText('EARLY has been used up.')).toHaveCount(0)
  await button(page, 'Pay again').click()
  await expect(page.getByRole('alert')).toHaveText(
    'EARLY has been used up. Tickets are at the normal price.',
  )
  await expect(button(page, 'Pay again')).toHaveCount(0)
  await expect(panel(page).getByText('EARLY has been used up.')).toHaveCount(1)
  await shot('pay-again-refused')
})

test('a visitor types a code in lower case, sees the old and new prices, and removes it again', async ({
  page,
  request,
}) => {
  const slug = await eventWithCode(request, { code: 'NEWSLETTER20', discount: fifthOff })
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'Standard', 2)
  await shot('box-closed')

  await typeCode(page, 'newsletter')
  await expect(page.getByRole('alert')).toHaveText("This code isn't valid.")
  await expect(field(page)).toHaveAccessibleDescription("This code isn't valid.")
  await expect(field(page)).toBeFocused()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
  await shot('not-valid')

  await field(page).fill('newsletter20')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await button(page, 'Apply').click()
  await expect(panel(page).getByText('NEWSLETTER20 · 20% off')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}\\?code=NEWSLETTER20$`))
  await expect(row(page, 'Standard')).toContainText('€28.00, was €35.00')
  await expect(button(page, 'Continue · €56.00')).toBeVisible()
  await expect(field(page)).toHaveCount(0)
  await expect(button(page, 'Have a promo code?')).toHaveCount(0)
  await expect(panel(page).getByRole('heading', { name: 'Tickets' })).toBeFocused()
  await expect(
    panel(page).getByText('NEWSLETTER20 was added. Ticket prices changed.'),
  ).toBeAttached()
  await shot('applied')

  await button(page, 'Remove NEWSLETTER20').click()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
  await expect(row(page, 'Standard').locator('s')).toHaveCount(0)
  await expect(button(page, 'Continue · €70.00')).toBeVisible()
  await expect(panel(page).getByRole('heading', { name: 'Tickets' })).toBeFocused()
  await expect(
    panel(page).getByText('NEWSLETTER20 was removed. Tickets are at the normal price.'),
  ).toBeAttached()
  await expect(button(page, 'Have a promo code?')).toBeVisible()
  await shot('removed')
})

test('a visitor opens the link of an ended code, is told so, and can still choose tickets at full price', async ({
  page,
  request,
}) => {
  const slug = await eventWithCode(request, { code: 'EARLY', discount: fifthOff })
  await endPromoCode(slug, 'EARLY')
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=early`)

  await expect(
    panel(page).getByText('EARLY has ended. Tickets are at the normal price.'),
  ).toBeVisible()
  await expect(button(page, 'Have a promo code?')).toHaveCount(0)
  await chooseTickets(page, 'Standard', 1)
  await expect(button(page, 'Pay €35.00')).toBeEnabled()
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await shot(`ended-${colorScheme}`)
  }

  // The ended code must not refuse an Order either.
  await chooseTickets(page, 'Standard', 0)
  await chooseTickets(page, 'General admission', 1)
  await button(page, 'Register').click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
})

test('a code that has not started says when it does, and typing another one replaces it', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request)
  await addPromoCode(owner, org, slug, {
    code: 'LASTCALL',
    discount: fifthOff,
    startsAt: '2098-01-18T09:00',
  })
  await addPromoCode(owner, org, slug, { code: 'EARLY', discount: fifthOff })
  await addPromoCode(owner, org, slug, { code: 'MARIA' })
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  const starts = 'LASTCALL starts on 18 January 2098 at 09:00.'
  await gotoHydrated(page, `/events/${slug}?code=LASTCALL`)
  await expect(panel(page).getByText(starts)).toBeVisible()
  await shot('not-started')

  await typeCode(page, 'maria')
  await expect(panel(page).getByText('MARIA was added.', { exact: true })).toHaveCount(2)
  await expect(page).toHaveURL(/\?code=MARIA$/)
  await expect(panel(page).getByText(starts)).toHaveCount(0)
  await expect(row(page, 'Standard').locator('s')).toHaveCount(0)
  await shot('without-a-discount')

  await field(page).fill('lastcall')
  await button(page, 'Apply').click()
  await expect(page.getByRole('alert')).toHaveText(starts)
  await expect(page).toHaveURL(/\?code=MARIA$/)

  await field(page).fill('early')
  await button(page, 'Apply').click()
  await expect(panel(page).getByText('EARLY · 20% off')).toBeVisible()
  await expect(page).toHaveURL(/\?code=EARLY$/)
})

test("a code for one Ticket Type leaves the others at full price, and stays applied through a Speaker's page", async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request)
  const types = await owner.rpc<{ id: string; name: string }[]>('event/ticketTypes', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
  })
  await addPromoCode(owner, org, slug, {
    code: 'SPEAKER',
    discount: free,
    ticketTypeIds: types.filter(({ name }) => name === 'Standard').map(({ id }) => id),
  })
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper' })
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=SPEAKER`)

  const applied = panel(page).getByText('SPEAKER · Free Standard tickets')
  await expect(applied).toBeVisible()
  await expect(row(page, 'Standard')).toContainText('Free, was €35.00')
  await expect(row(page, 'Gold')).toContainText('€60.00')
  await expect(row(page, 'Gold').locator('s')).toHaveCount(0)
  await shot('one-ticket-type')

  await page.getByRole('link', { name: 'Grace Hopper' }).click()
  await expect(page).toHaveURL(/\/speakers\/[^/]+\?code=SPEAKER$/)
  // Loaded afresh, as from a shared link.
  await gotoHydrated(page, page.url())
  await page.getByRole('main').getByRole('link', { name: 'Tech Summit' }).click()
  await expect(applied).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}\\?code=SPEAKER$`))
  await settled(page)
  await applied.scrollIntoViewIfNeeded()
  await shot('back-from-the-speaker')
})

test('a Buyer who needs more places than a code has left removes it and goes on at full price', async ({
  page,
  request,
}) => {
  const slug = await eventWithCode(request, { code: 'GUEST', discount: free, maxTickets: 1 })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=GUEST`)
  await chooseTickets(page, 'Standard', 2)

  await button(page, 'Register').click()
  await expect(page.getByRole('alert')).toHaveText('Only 1 ticket is left on GUEST.')
  await shot('too-few-places')

  await button(page, 'Remove GUEST').click()
  await expect(button(page, 'Pay €70.00')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a Buyer back from an unpaid Checkout still sees the working code, and can remove it', async ({
  page,
  request,
}) => {
  const slug = await eventWithCode(request, { code: 'EARLY', discount: fifthOff })
  await arrangePendingCheckout(await signInPage(page, 'Ada King'), slug, 2800)
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}?code=EARLY`)

  await expect(panel(page).getByText('Payment pending').first()).toBeVisible()
  await expect(panel(page).getByText('EARLY · 20% off')).toBeVisible()
  await expect(row(page, 'Standard')).toContainText('€28.00, was €35.00')
  await shot('unpaid-checkout')

  await button(page, 'Remove EARLY').click()
  await expect(row(page, 'Standard').locator('s')).toHaveCount(0)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('the old and new prices fit the bar and the list, apart from the names', async ({
    page,
    request,
  }) => {
    const slug = await eventWithCode(request, {
      code: 'NEWSLETTER20',
      discount: { kind: 'percentage', bp: 2000 },
    })
    const shot = screenshots(page)
    await gotoHydrated(page, `/events/${slug}?code=NEWSLETTER20`)
    await page
      .getByRole('radio', { name: /^General admission, Free/ })
      .first()
      .focus()
    await page.keyboard.press('ArrowRight')
    await expect(
      page.getByRole('radio', { name: 'Standard, €28.00, was €35.00' }).first(),
    ).toBeChecked()
    await expect(bar(page).locator('s')).toHaveText('€35.00')
    await expect(bar(page)).toContainText('€28.00')
    await settled(page)
    await shot('bar')

    await bar(page).getByRole('button', { name: 'Get ticket' }).click()
    await chooseTickets(page, 'Standard', 2)
    await expect(button(page, 'Continue · €56.00')).toBeVisible()
    for (const name of ['General admission', 'Standard', 'Supporter']) {
      const label = row(page, name).getByText(name, { exact: true })
      const [text, price] = [await boxOf(label), await boxOf(row(page, name).locator('p').last())]
      // One line of text is 23px high; a name of one word never breaks inside it.
      if (name !== 'General admission') expect(text.height).toBeLessThan(30)
      expect(price.x - (text.x + text.width)).toBeGreaterThanOrEqual(8)
    }
    await fitsViewport(page)
    await settled(page)
    await shot('sheet')
  })

  test('a code is typed and removed in the sheet, which stays open', async ({ page, request }) => {
    const code = 'L'.repeat(40)
    const slug = await eventWithCode(request, { code, discount: fifthOff })
    const shot = screenshots(page)
    await gotoHydrated(page, `/events/${slug}`)
    await bar(page).getByRole('button', { name: 'Get ticket' }).click()
    await typeCode(page, 'nope!')
    await expect(page.getByRole('alert')).toHaveText("This code isn't valid.")
    await fitsViewport(page)
    await isOnOneLine(button(page, 'Apply'))
    await shot('box')

    await field(page).fill(code.toLowerCase())
    await field(page).press('Enter')
    await expect(panel(page).getByText(`${code} · 20% off`)).toBeVisible()
    await expect(row(page, 'Standard')).toContainText('€28.00')
    await fitsViewport(page)
    await shot('applied')

    await button(page, `Remove ${code}`).click()
    await expect(button(page, 'Have a promo code?')).toBeVisible()
  })
})
