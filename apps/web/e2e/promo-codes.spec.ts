import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addMember,
  addPromoCode,
  addTicketType,
  createEvent,
  createOrg,
  priceTicketTypes,
  promoCodeEntry,
  register,
  setRegistrations,
  signedInPerson,
  signInPage,
  summit,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport, refusalIsInView } from './layout'
import { choose, menuOf } from './menu'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const editor = (page: Page, code: string) => page.getByRole('dialog', { name: `Edit ${code}` })
const edit = (page: Page, code: string) =>
  page.getByRole('button', { name: `Edit ${code}`, exact: true })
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
  await expect(codes(page)).toHaveText([/^NEWSLETTER20Working20% off0 of 50 tickets€0\.00sales/])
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

test('an owner turns a code off, its link shows full prices, and turning it on brings the discount back', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const { org, slug } = await summit(request, { organizer: owner })
  await addPromoCode(owner, org, slug, {
    code: 'LEAKED',
    discount: { kind: 'percentage', bp: 10_000 },
  })
  const visitor = await page.context().newPage()
  const standard = visitor.getByRole('listitem').filter({ hasText: 'Standard' }).last()
  const openLink = () => gotoHydrated(visitor, `/events/${slug}?code=LEAKED`)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/promo-codes`)
  await menuOf(page, 'LEAKED').click()
  await shot('menu')
  await page.keyboard.press('Escape')
  await choose(page, 'LEAKED', 'Turn off')
  await expect(codes(page)).toHaveText([/^LEAKEDOff/])
  await shot('off')
  await openLink()
  await expect(standard).toContainText('€35.00')
  await expect(standard.locator('s')).toHaveCount(0)
  await shot('full-price', visitor)

  await choose(page, 'LEAKED', 'Turn on')
  await expect(codes(page)).toHaveText([/^LEAKEDWorking/])
  await openLink()
  await expect(standard.locator('s')).toHaveText('€35.00')
  await shot('discount-back', visitor)
})

test('an owner edits a used code but not its text, and keeps the places used', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const { org, slug } = await summit(request, { organizer: owner })
  await addPromoCode(owner, org, slug, {
    code: 'MARIA',
    maxTickets: 5,
    startsAt: '2020-01-10T09:00',
    endsAt: '2098-01-15T23:59',
  })
  await register(await signedInPerson(request, 'Ada King'), slug, 2, [], false, 'MARIA')
  const form = editor(page, 'MARIA')
  const code = form.getByRole('textbox', { name: 'Code' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/promo-codes`)
  await menuOf(page, 'MARIA').click()
  await expect(page.getByRole('menuitem')).toHaveText(['Turn off'])
  await page.keyboard.press('Escape')
  await edit(page, 'MARIA').click()
  await expect(code).toHaveValue('MARIA')
  await expect(code).not.toBeEditable()
  await expect(form.getByText("This code has been used, so its text can't change")).toBeVisible()
  await shot('text-fixed')

  await form.getByRole('radio', { name: 'Percentage' }).check()
  await form.getByLabel('Percentage off each ticket').fill('20')
  await form.getByRole('combobox', { name: 'Ends (optional)' }).fill('15 Jan 2021')
  await form.getByLabel('Number of tickets').fill('1')
  await form.getByRole('button', { name: 'Save code' }).click()
  await expect(form.getByRole('alert')).toHaveText(
    "This code is used for 2 tickets, so its number of tickets can't be lower.",
  )
  await expect(form.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await shot('limit-refused')

  await form.getByLabel('Number of tickets').fill('2')
  await form.getByRole('button', { name: 'Save code' }).click()
  await expect(form).toHaveCount(0)
  await expect(codes(page)).toHaveText([
    /^MARIAEnded20% off · ended Jan 15, 2021, 11:59 PM GMT\+22 of 2 tickets/,
  ])
  // Its end has passed, and it still saves without moving it.
  await edit(page, 'MARIA').click()
  await form.getByLabel('Number of tickets').fill('')
  await form.getByRole('button', { name: 'Save code' }).click()
  await expect(form).toHaveCount(0)
  await expect(codes(page)).toHaveText([/ended Jan 15, 2021, 11:59 PM GMT\+22 tickets€0\.00sales/])
  await shot('saved')
})

test('an owner whose copy is outdated reloads it before saving, and it stays limited to every ticket type there is', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Pricing in a Downturn' })
  const at = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const [only] = await owner.rpc<{ id: string }[]>('event/ticketTypes', at)
  if (!only) throw new Error('No Ticket Type')
  await addPromoCode(owner, org, slug, { code: 'SPEAKER', ticketTypeIds: [only.id] })
  const { items } = await owner.rpc<{ items: { id: string }[] }>('event/promoCodes', at)
  const form = editor(page, 'SPEAKER')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/promo-codes`)
  await edit(page, 'SPEAKER').click()
  await form.getByLabel('Number of tickets').fill('7')
  await owner.rpc('event/turnPromoCode', { ...at, promoCodeId: items[0]?.id, on: false })
  await refusalIsInView(page, form.getByRole('button', { name: 'Save code' }), shot, 'outdated')
  await expect(form.getByRole('alert')).toContainText(
    'This promo code changed since you opened it. Reload to see the latest version.',
  )
  await expect(form.getByLabel('Number of tickets')).toHaveValue('7')
  await form.getByRole('button', { name: 'Reload' }).click()
  await expect(form.getByRole('alert')).toHaveCount(0)
  await expect(form.getByLabel('Number of tickets')).toHaveValue('')
  await form.getByLabel('Number of tickets').fill('8')
  await form.getByRole('button', { name: 'Save code' }).click()
  await expect(form).toHaveCount(0)
  await expect(codes(page)).toHaveText([
    /^SPEAKEROffNo discount · General admission only0 of 8 tickets/,
  ])
  await shot('saved')
})

test('an owner whose page is behind sees the new text before deleting a code, and keeps its new ticket type', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Pricing in a Downturn' })
  const at = { orgSlug: org.slug, code: shortCodeOf(slug) }
  await addPromoCode(owner, org, slug, { code: 'OLD' })
  const { items } = await owner.rpc<{ items: { id: string; version: number }[] }>(
    'event/promoCodes',
    at,
  )
  const confirm = page.getByRole('alertdialog')
  const form = editor(page, 'NEW')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/promo-codes`)
  await expect(codes(page)).toHaveText([/^OLD/])
  await addTicketType(owner, org, slug, { name: 'Club', priceCents: 0, vatRateBp: 0 })
  const types = await owner.rpc<{ id: string }[]>('event/ticketTypes', at)
  await owner.rpc('event/updatePromoCode', {
    ...at,
    promoCodeId: items[0]?.id,
    version: items[0]?.version,
    promoCode: promoCodeEntry({ code: 'NEW', ticketTypeIds: types.map(({ id }) => id) }),
  })

  await choose(page, 'OLD', 'Delete')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm.getByRole('alert')).toContainText('This promo code changed')
  await shot('delete-refused')
  await confirm.getByRole('button', { name: 'Reload' }).click()
  await expect(confirm).toHaveAccessibleName('Delete NEW?')
  await expect(confirm.getByRole('alert')).toHaveCount(0)
  await confirm.getByRole('button', { name: 'Keep it' }).click()

  // The page read its ticket types before Club was added.
  await edit(page, 'NEW').click()
  await expect(form.getByRole('checkbox', { name: 'Club' })).toBeChecked()
  await form.getByLabel('Number of tickets').fill('5')
  await form.getByRole('button', { name: 'Save code' }).click()
  await expect(form).toHaveCount(0)
  await expect(codes(page)).toHaveText([
    /^NEWWorkingNo discount · General admission and Club only0 of 5 tickets/,
  ])
  await shot('still-limited-to-both')
})

test('an owner deletes a ticket type only once the code limited to it is gone', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const { org, slug, url } = await eventWithPaidTicketTypes(owner)
  const types = await owner.rpc<{ id: string; name: string }[]>('event/ticketTypes', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
  })
  const ticketTypeIds = types.filter(({ name }) => name === 'Supporter').map(({ id }) => id)
  await addPromoCode(owner, org, slug, { code: 'SPEAKER', ticketTypeIds })
  await addPromoCode(owner, org, slug, { code: 'MARIA' })
  const confirm = page.getByRole('alertdialog')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await choose(page, 'Supporter', 'Delete')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm.getByRole('alert')).toHaveText(
    'The promo code SPEAKER is limited to this ticket type. Edit or delete it first.',
  )
  await shot('ticket-type-refused')

  await gotoHydrated(page, url)
  await choose(page, 'SPEAKER', 'Delete')
  await expect(confirm).toContainText("This can't be undone.")
  await shot('confirm')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(codes(page)).toHaveText([/^MARIA/])
  await expect(page.getByRole('heading', { name: 'Promo codes', level: 2 })).toBeFocused()
  await shot('code-deleted')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await choose(page, 'Supporter', 'Delete')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(menuOf(page, 'Supporter')).toHaveCount(0)
  await shot('ticket-type-deleted')
})

test('staff see what each code sold and copy a link, but cannot add one', async ({
  page,
  request,
}) => {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug } = await summit(request, { organizer: owner })
  await addPromoCode(owner, org, slug, { code: 'MARIA' })
  await addPromoCode(owner, org, slug, { code: 'NEWSLETTER20', maxTickets: 10 })
  await addMember(owner, org, staff, 'staff')
  for (const [name, promoCode, tickets, status] of [
    ['Ada King', 'MARIA', 1, 'active'],
    ['Grace Hopper', 'NEWSLETTER20', 3, 'active'],
    ['Lin Chen', 'NEWSLETTER20', 2, 'pending'],
  ] as const) {
    const buyer = await signedInPerson(request, name)
    await register(buyer, slug, tickets, [], false, promoCode)
    await setRegistrations(buyer, slug, { status, priceCents: 3500 })
  }
  const shot = screenshots(page)
  await page.setViewportSize({ width: 1280, height: 900 })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/promo-codes`)
  await expect(codes(page)).toHaveText([
    /^NEWSLETTER20WorkingNo discount5 of 10 tickets2 being paid€105\.00sales/,
    /^MARIAWorkingNo discount1 ticket€35\.00sales/,
  ])
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await shot(`sold-${colorScheme}`)
  }
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Copy link', 'Copy link'])
  // Without the permission to write to the clipboard, the link is there to copy by hand.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('Denied'))
  })
  await page.getByRole('button', { name: 'Copy link for MARIA' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText(`${slug}?code=MARIA`)
  await shot('staff')
})

test('an owner cancels the Event, and its codes stay with nothing sold and take no new one', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const { org, slug } = await summit(request, { organizer: owner })
  await addPromoCode(owner, org, slug, { code: 'MARIA', maxTickets: 5 })
  const buyer = await signedInPerson(request, 'Ada King')
  await register(buyer, slug, 2, [], false, 'MARIA')
  await setRegistrations(buyer, slug, { status: 'active', priceCents: 3500 })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/promo-codes`)
  await expect(codes(page)).toHaveText([/2 of 5 tickets€70\.00sales/])
  await shot('sold')
  await choose(page, 'Tech Summit', 'Cancel Event')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel Event' }).click()
  await expect(page.getByRole('main')).toContainText(
    "This Event was cancelled, so it can't be edited.",
  )
  await expect(codes(page)).toHaveText([/^MARIAWorkingNo discount0 of 5 tickets€0\.00sales/])
  await expect(page.getByRole('main').getByRole('listitem').getByRole('button')).toHaveText([
    'Copy link',
  ])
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
    await expect(codes(page)).toHaveText([/Free · from .* until .*0 of 1,000,000 tickets/])
    await fitsViewport(page)
    await shot('list')
    await add(page).click()
    await dialog(page).getByRole('textbox', { name: 'Code' }).fill(longest)
    await fitsViewport(page)
    await shot('dialog')
  })
})
