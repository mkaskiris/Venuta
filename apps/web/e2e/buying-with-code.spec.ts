import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addPromoCode,
  addTicketType,
  connectStripe,
  createEvent,
  createOrg,
  priceTicketTypes,
  publishEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { chooseTickets, panel } from './buying'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { fitsViewport, settled } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const desktop = { width: 1280, height: 900 }

/**
 * A Published Event of an Org with terms: free General admission, Standard at 35.00 and Supporter
 * at 75.00. Its Stripe account exists only in the database.
 */
async function eventWithCode(
  request: APIRequestContext,
  promoCode: Parameters<typeof addPromoCode>[3],
) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme', termsUrl: 'https://acme.example/terms' })
  await connectStripe(org, 'acct_e2e')
  const slug = await createEvent(owner, org, { title: 'Pricing in a Downturn' })
  const prices = { Standard: 3500, Supporter: 7500 }
  for (const name of Object.keys(prices)) {
    await addTicketType(owner, org, slug, { name, priceCents: 0, vatRateBp: 0 })
  }
  await publishEvent(owner, org, slug)
  // Adding or publishing a paid one asks Stripe about the account.
  for (const [name, priceCents] of Object.entries(prices)) {
    await priceTicketTypes(slug, priceCents, name)
  }
  await addPromoCode(owner, org, slug, promoCode)
  return slug
}

const row = (page: Page, name: string) =>
  panel(page).getByRole('listitem').filter({ hasText: name })
const button = (page: Page, name: string | RegExp) => panel(page).getByRole('button', { name })
const bar = (page: Page) => page.locator('[data-slot=ticket-bar]')

const free = { kind: 'percentage', bp: 10_000 } as const

test('a visitor opens the link of a 100% code and registers without a payment page', async ({
  page,
  request,
}) => {
  const slug = await eventWithCode(request, { code: 'GUEST', discount: free })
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
  await expect(
    panel(page)
      .getByText('You’re registered')
      .or(panel(page).getByText(/registered/)),
  ).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}\\?code=GUEST$`))
  await shot('registered')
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

  const other = await signedInPerson(request, 'Grace Hopper')
  const code = shortCodeOf(slug)
  const { event } = await other.rpc<{ event: { ticketTypes: { id: string; name: string }[] } }>(
    'event/getPublished',
    { code },
  )
  const ticketTypeId = event.ticketTypes.find(({ name }) => name === 'Standard')?.id
  await other.rpc('event/register', {
    code,
    tickets: [{ ticketTypeId, quantity: 1 }],
    promoCode: 'GUEST',
  })

  await button(page, 'Register').click()
  await expect(page.getByRole('alert')).toHaveText(
    'GUEST has been used up. Tickets are at the normal price.',
  )
  await expect(row(page, 'Standard')).toContainText('€35.00')
  await expect(row(page, 'Standard').locator('s')).toHaveCount(0)
  await expect(panel(page).getByRole('status')).toHaveText('1 ticket, €35.00')
  await expect(page.getByRole('checkbox', { name: /terms/ })).toBeVisible()
  await shot('code-used-up')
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
})
