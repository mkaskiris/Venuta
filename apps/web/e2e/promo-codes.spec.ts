import type { Page } from '@playwright/test'
import {
  addMember,
  addPromoCode,
  addTicketType,
  cancelEvent,
  createEvent,
  createOrg,
  priceTicketTypes,
  publishEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const codes = (page: Page) => page.getByRole('main').getByRole('listitem')
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Add promo code' })
const add = (page: Page) => page.getByRole('main').getByRole('button', { name: 'Add code' })
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Add code' })

/** An Event with a free Ticket Type and paid ones called Standard, at 35.00, and Supporter, at 75.00. */
async function eventWithPaidTicketTypes(owner: Parameters<typeof createOrg>[0]) {
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Pricing in a Downturn' })
  for (const [name, priceCents] of [
    ['Standard', 3500],
    ['Supporter', 7500],
  ] as const) {
    await addTicketType(owner, org, slug, { name, priceCents: 0, vatRateBp: 0 })
    await priceTicketTypes(slug, priceCents, name)
  }
  return { org, slug, url: `/orgs/${org.slug}/events/${slug}/promo-codes` }
}

test('an owner adds a code with a percentage and a ticket limit and copies its link', async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const owner = await signInPage(page, 'Olive Owner')
  const { slug, url } = await eventWithPaidTicketTypes(owner)
  const link = `${baseURL}/events/${slug}?code=NEWSLETTER20`
  const shot = screenshots(page)

  await gotoHydrated(page, url)
  await expect(page.getByText('No promo codes yet.')).toBeVisible()
  await shot('empty')

  await add(page).click()
  await dialog(page).getByRole('textbox', { name: 'Code' }).fill('newsletter20')
  await expect(dialog(page).getByText(link)).toBeVisible()
  await dialog(page).getByLabel('Percentage off each ticket').fill('20')
  await expect(dialog(page).getByRole('checkbox')).toHaveCount(3)
  await expect(dialog(page).getByText('€35.00 → €28.00')).toBeVisible()
  await expect(dialog(page).getByText('€75.00 → €60.00')).toBeVisible()
  await dialog(page).getByLabel('Number of tickets').fill('50')
  await expect(dialog(page).getByText('Athens time')).toHaveCount(2)
  await shot('filled-in')
  await save(page).click()

  await expect(dialog(page)).toHaveCount(0)
  await expect(codes(page)).toHaveText([/^NEWSLETTER20Working20% off · up to 50 tickets/])
  await page.getByRole('button', { name: 'Copy link for NEWSLETTER20' }).click()
  await expect(page.getByRole('button', { name: 'Link for NEWSLETTER20 copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link)
  await shot('copied')
})

test('an owner limits a code to a Ticket Type and a period, and sees each mistake at its field', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const { org, slug, url } = await eventWithPaidTicketTypes(owner)
  await addPromoCode(owner, org, slug, { code: 'SPEAKER' })
  const shot = screenshots(page)
  const form = dialog(page)
  const field = (name: string) => form.getByRole('textbox', { name })
  const moment = (name: string) => form.getByRole('combobox', { name })

  await gotoHydrated(page, url)
  await add(page).click()
  await form.getByRole('radio', { name: 'Amount' }).check()
  await field('Number of tickets').fill('1,000')
  for (const checkbox of await form.getByRole('checkbox').all()) await checkbox.uncheck()
  await moment('Ends (optional)').fill('5 Jan 2098')
  await page.keyboard.press('Tab')
  await save(page).click()
  for (const mistake of [
    'Add a code',
    'Add an amount',
    'Pick at least one ticket type',
    'Use a whole number from 1 to 1,000,000, or leave it empty',
    'Add a time',
  ]) {
    await expect(form.getByText(mistake)).toBeVisible()
  }
  await expect(field('Code')).toBeFocused()
  await shot('mistakes')

  await field('Code').fill('Speaker')
  await field('Amount off each ticket (EUR)').fill('15,00')
  await field('Number of tickets').fill('')
  await form.getByRole('checkbox', { name: 'Standard' }).check()
  await expect(form.getByText('€35.00 → €20.00')).toBeVisible()
  await expect(form.getByText('€75.00', { exact: true })).toBeVisible()
  await moment('Starts (optional)').fill('10 Jan 2098')
  await moment('Start time').fill('09:00')
  await moment('End time').fill('23:59')
  await page.keyboard.press('Tab')
  await expect(form.getByText('Must be after the start')).toBeVisible()
  await moment('Ends (optional)').fill('15 Jan 2098')
  await page.keyboard.press('Tab')
  await save(page).click()
  await expect(form.getByRole('alert')).toHaveText(
    'This Event already has this code. Use another one.',
  )
  await shot('code-taken')

  await field('Code').fill('LASTCALL')
  await save(page).click()
  await expect(codes(page)).toHaveText([
    /^LASTCALLScheduled€15\.00 off · from Jan 10, 2098, 9:00 AM GMT\+2 until Jan 15, 2098, 11:59 PM GMT\+2 · Standard only/,
    /^SPEAKERWorkingNo discount/,
  ])
  await shot('added-on-top')
})

test('staff see the codes and copy a link, but cannot add one', async ({ page, request }) => {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug, url } = await eventWithPaidTicketTypes(owner)
  await addPromoCode(owner, org, slug, { code: 'MARIA' })
  await addMember(owner, org, staff, 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, url)
  await expect(codes(page)).toHaveText([/^MARIAWorkingNo discount/])
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Copy link'])
  // Without the permission to write to the clipboard, the link is there to copy by hand.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('Denied'))
  })
  await page.getByRole('button', { name: 'Copy link for MARIA' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText(`${slug}?code=MARIA`)
  await shot('staff')
})

test('a cancelled Event keeps its codes and takes no new one', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Pricing in a Downturn' })
  await addPromoCode(owner, org, slug, { code: 'MARIA' })
  await publishEvent(owner, org, slug)
  await cancelEvent(owner, org, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/promo-codes`)
  await expect(codes(page)).toHaveCount(1)
  await expect(page.getByRole('main')).toContainText(
    "This Event was cancelled, so it can't be edited.",
  )
  await expect(add(page)).toHaveCount(0)
  await shot('read-only')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the longest code fits the list and the dialog', async ({ page }) => {
    const owner = await signInPage(page, 'Olive Owner')
    const { org, slug, url } = await eventWithPaidTicketTypes(owner)
    const longest = 'W'.repeat(40)
    await addPromoCode(owner, org, slug, {
      code: longest,
      discount: { kind: 'percentage', bp: 10_000 },
      maxTickets: 1_000_000,
      startsAt: '2098-01-10T09:00',
      endsAt: '2098-11-15T23:59',
    })
    const shot = screenshots(page)

    await gotoHydrated(page, url)
    await expect(codes(page)).toHaveText([/Free · from .* until .* · up to 1,000,000 tickets/])
    await fitsViewport(page)
    await shot('list')
    await add(page).click()
    await dialog(page).getByRole('textbox', { name: 'Code' }).fill(longest)
    await fitsViewport(page)
    await shot('dialog')
  })
})
