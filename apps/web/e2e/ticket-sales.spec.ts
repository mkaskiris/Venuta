import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addMember,
  addPromoCode,
  addTicketType,
  arrangePendingCheckout,
  createEvent,
  createOrg,
  editEvent,
  eventWithFreeTicketTypes,
  publishEvent,
  publishedEvent,
  setSales,
  signedInPerson,
  signInPage,
} from './arrange'
import { chooseTickets, panel, quantityOf } from './buying'
import { closePicker } from './event-times'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated, refocus } from './session'
import { screenshots } from './shots'

const phone = { width: 390, height: 844 }
const bar = (page: Page) => page.locator('[data-slot=ticket-bar]')
const row = (page: Page, name: string) =>
  panel(page).getByRole('listitem').filter({ hasText: name })

// In Athens, where the Events are: Friday 5 March 2100 at 10:00.
const opens = { salesStartAt: new Date('2100-03-05T08:00:00Z') }
const over = { salesEndAt: new Date('2026-01-01T00:00:00Z') }
const in2100 = { startsAt: '2100-05-20T09:00', endsAt: '2100-05-20T17:00' }

/** Types a start or an end of sales, as `YYYY-MM-DD` and `HH:mm`. */
async function fillSales(page: Page, which: 'start' | 'end', date: string, time: string) {
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(`Sales ${which}`).fill(date)
  const label = which === 'start' ? 'Start time' : 'End time'
  await dialog.getByRole('combobox', { name: label }).fill(time)
  await closePicker(page)
}

test('an owner sets when a Ticket Type is on sale, changes it and clears it', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', ...in2100 })
  await addTicketType(owner, org, slug, { name: 'Early Bird', priceCents: 0, vatRateBp: 0 })
  await publishEvent(owner, org, slug)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const early = page.getByRole('listitem').filter({ hasText: 'Early Bird' })
  const edit = early.getByRole('button', { name: 'Edit' })
  const save = dialog.getByRole('button', { name: 'Save ticket type' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(early).toContainText('On sale')
  await edit.click()
  await fillSales(page, 'start', '2100-03-05', '10:00')
  await fillSales(page, 'end', '2100-03-05', '10:00')
  await save.click()
  await expect(dialog.getByText('Must be after the start')).toBeVisible()
  await expect(dialog.getByLabel('Sales end')).toHaveAttribute('aria-invalid', 'true')
  await shot('end-refused')

  await fillSales(page, 'end', '2100-04-01', '00:00')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(early).toContainText('Not on sale yet')
  await expect(early).toContainText(
    /Sales from Mar 5, 2100, 10:00\sAM GMT\+2 until Apr 1, 2100, 12:00\sAM GMT\+3/,
  )
  await shot('not-on-sale-yet')
  await page.setViewportSize(phone)
  await fitsViewport(page)
  await shot('not-on-sale-yet-on-a-phone')

  await edit.click()
  await expect(dialog.getByRole('combobox', { name: 'Start time' })).toHaveValue('10:00')
  await fillSales(page, 'start', '', '')
  await fillSales(page, 'end', '2026-01-01', '09:00')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(early).toContainText('Sales ended')
  await page.setViewportSize({ width: 1280, height: 800 })
  await shot('sales-ended')

  await edit.click()
  await fillSales(page, 'end', '', '')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(early).toContainText('On sale')
  await expect(early).not.toContainText('Sales ')
  await shot('cleared')
})

for (const { what, tab, query, field } of [
  { what: 'a Ticket Type', tab: 'tickets', query: 'ticketTypes', field: 'Name' },
  { what: 'a promo code', tab: 'promo-codes', query: 'promoCodes', field: 'Number of tickets' },
]) {
  test(`${what} open for editing keeps its period when the Event’s time zone changes elsewhere`, async ({
    page,
  }) => {
    await page.clock.install()
    const owner = await signInPage(page, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, { title: 'Tech Summit', ...in2100 })
    await setSales(slug, 'General admission', opens)
    await addPromoCode(owner, org, slug, { code: 'EARLY', startsAt: '2100-03-05T10:00' })
    const dialog = page.getByRole('dialog')
    const start = dialog.getByRole('combobox', { name: 'Start time' })

    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/${tab}`)
    await page.getByRole('main').getByRole('button', { name: /^Edit/ }).click()
    await dialog.getByLabel(field).fill('7')
    await editEvent(owner, org, slug, {
      title: 'Tech Summit',
      ...in2100,
      timeZone: 'Europe/London',
    })
    await refocus(page, 'event/get')
    await expect(start).toHaveValue('10:00')
    await dialog.getByRole('button', { name: /^Save/ }).click()
    await expect(dialog).toHaveCount(0)

    const saved = JSON.stringify(
      await owner.rpc(`event/${query}`, { orgSlug: org.slug, code: shortCodeOf(slug) }),
    )
    expect(saved).toContain('2100-03-05T08:00:00.000Z')
  })
}

test('staff see when a Ticket Type is on sale but can’t change it', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', ...in2100 })
  await setSales(slug, 'General admission', opens)
  await addMember(owner, org, await signInPage(page, 'Stan Staff'), 'staff')
  const shot = screenshots(page)
  const general = page.getByRole('listitem').filter({ hasText: 'General admission' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)

  await expect(general).toContainText('Not on sale yet')
  await expect(general).toContainText('Sales from Mar 5, 2100')
  await expect(general.getByRole('button')).toHaveCount(0)
  await shot('staff')
})

test('a visitor sees when each Ticket Type goes on sale, and buys only one that is', async ({
  page,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request, { ...in2100, names: ['VIP', 'Early Bird'] })
  await setSales(slug, 'VIP', opens)
  await setSales(slug, 'Early Bird', over)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)

  await expect(row(page, 'VIP')).toContainText('On sale Friday 5 March, 10:00')
  await expect(row(page, 'Early Bird')).toContainText('Sales ended')
  await expect(quantityOf(page, 'General admission')).toBeVisible()
  await expect(quantityOf(page, 'VIP')).toHaveCount(0)
  await expect(quantityOf(page, 'Early Bird')).toHaveCount(0)
  await row(page, 'VIP').click()
  await expect(panel(page).getByRole('button', { name: 'Continue · Free' })).toBeEnabled()
  await shot('one-on-sale')

  await page.setViewportSize(phone)
  await fitsViewport(page)
  await expect(bar(page)).toContainText('VIPOn sale Friday 5 March, 10:00')
  await bar(page).getByRole('button', { name: 'Other tickets' }).click()
  await expect(row(page, 'VIP')).toContainText('On sale Friday 5 March, 10:00')
  await shot('one-on-sale-on-a-phone')
})

for (const { when, period, title, text } of [
  {
    when: 'before sales open',
    period: opens,
    title: 'Not on sale yet',
    text: 'On sale Friday 5 March, 10:00',
  },
  { when: 'after sales end', period: over, title: 'Sales ended', text: 'Sales ended' },
]) {
  test(`${when} the page and its bar say so instead of selling`, async ({ page, request }) => {
    const slug = await publishedEvent(request, { title: 'Tech Summit', ...in2100 })
    await setSales(slug, 'General admission', period)
    const shot = screenshots(page)

    await gotoHydrated(page, `/events/${slug}`)
    await expect(row(page, 'General admission')).toContainText(text)
    await expect(panel(page).getByRole('button', { name: text })).toBeDisabled()
    await shot('page')

    await page.setViewportSize(phone)
    await fitsViewport(page)
    await expect(bar(page)).toContainText(title)
    await expect(bar(page)).toContainText(text)
    await shot('bar')
    await bar(page).getByRole('button', { name: 'See tickets' }).click()
    await expect(panel(page).getByRole('button', { name: text })).toBeDisabled()
    await shot('sheet')
  })
}

test('an Order from a page opened before sales ended is refused, and says why', async ({
  page,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request)
  await signInPage(page, 'Ada')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'VIP', 1)
  await setSales(slug, 'VIP', over)
  await panel(page).getByRole('button', { name: 'Register' }).click()

  await expect(panel(page).getByRole('alert')).toHaveText('Sales of VIP have ended.')
  await expect(row(page, 'VIP')).toContainText('Sales ended')
  await shot('refused')
})

test('paying again after sales ended is refused, and says why', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await arrangePendingCheckout(await signInPage(page, 'Ada'), slug, 12100)
  await setSales(slug, 'General admission', over)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await panel(page).getByRole('button', { name: 'Pay again' }).click()

  await expect(panel(page).getByRole('alert')).toHaveText('Sales of General admission have ended.')
  await expect(panel(page).getByText('Payment pending').first()).toBeVisible()
  await shot('pay-again-refused')
})
