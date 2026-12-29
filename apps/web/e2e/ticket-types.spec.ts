import { shortCodeOf } from '@venuta/core/rules'
import { redPng } from '@venuta/core/testing'
import {
  type ApiOrg,
  type ApiPerson,
  addMember,
  addTicketType,
  alwaysOnSale,
  cancelEvent,
  connectStripe,
  createEvent,
  createOrg,
  endEvent,
  publishEvent,
  signedInPerson,
  signInPage,
  testStripeAccount,
} from './arrange'
import { chooseTickets, quantityOf } from './buying'
import { fillEventTimes } from './event-times'
import { expect, test } from './fixtures'
import { fitsViewport, refusalIsInView } from './layout'
import { choose, menuOf } from './menu'
import { gotoHydrated, refocus } from './session'
import { screenshots } from './shots'

test('an owner adds, edits and deletes a Ticket Type', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const tickets = page.getByRole('listitem')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(page.getByRole('heading', { name: 'Ticket types' })).toBeVisible()
  await expect(tickets.filter({ hasText: 'General admission' })).toContainText('Free')
  await expect(page.getByText(/^(This Event|Only owners and admins) /)).toHaveCount(0)
  await shot('ticket-types')

  await page.getByRole('button', { name: 'Add ticket type' }).click()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByText(
      "For online Events, choosing the right VAT rate is your organization's responsibility.",
    ),
  ).toBeVisible()
  await dialog.getByLabel('Name').fill('VIP')
  await dialog.getByLabel('Description').fill('Lounge access')
  await dialog.getByLabel('Price including VAT (EUR)').fill('12.50')
  await dialog.getByLabel('VAT rate (%)').fill('21')
  await dialog.getByLabel('Capacity').fill('50')
  // Enter saves with the end of the form still out of view.
  await dialog.getByLabel('Name').press('Enter')
  await expect(dialog.getByRole('alert')).toHaveText(
    'Paid tickets need a Stripe account that can take payments.',
  )
  await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await shot('paid-refused')

  await dialog.getByLabel('Price including VAT (EUR)').fill('0')
  await dialog.getByRole('button', { name: 'Save ticket type' }).click()
  await expect(dialog).toHaveCount(0)
  const vip = tickets.filter({ hasText: 'VIP' })
  await expect(vip).toContainText('Free')
  await expect(vip).toContainText('0 of 50 taken')
  await expect(vip.locator('[data-slot=capacity-bar]')).toBeVisible()
  await shot('added')

  await vip.getByRole('button', { name: 'Edit' }).click()
  await expect(dialog.getByLabel('VAT rate (%)')).toHaveValue('21')
  await expect(dialog.getByLabel('Description')).toHaveValue('Lounge access')
  await dialog.getByLabel('Description').clear()
  await dialog.getByLabel('Name').fill('VIP lounge')
  await dialog.getByLabel('Capacity').fill('')
  await dialog.getByRole('button', { name: 'Save ticket type' }).click()
  const lounge = tickets.filter({ hasText: 'VIP lounge' })
  await expect(lounge).toContainText('0 taken')
  await expect(lounge.locator('[data-slot=capacity-bar]')).toHaveCount(0)
  await shot('edited')

  // By keyboard: the focus returns to the menu's button when its dialog closes.
  const more = menuOf(lounge, 'VIP lounge')
  const confirm = page.getByRole('alertdialog')
  await more.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(confirm.getByRole('button', { name: 'Keep it' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(confirm).toHaveCount(0)
  await expect(more).toBeFocused()

  await choose(page, 'VIP lounge', 'Delete')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(lounge).toHaveCount(0)
  await expect(tickets.filter({ hasText: 'General admission' })).toBeVisible()
  await shot('deleted')
})

test('an owner picks the look of a ticket, by keyboard too', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const banner = { orgSlug: org.slug, code: shortCodeOf(slug), slot: 'banner', version: 0 }
  await owner.upload('event/setImage', banner, redPng)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const looks = dialog.getByRole('group', { name: 'Ticket look' })
  const look = (name: string) => looks.getByRole('radio', { name, exact: true })
  const preview = dialog.locator('[data-slot=ticket]')
  const swatchOf = (name: string) =>
    page.getByRole('listitem').filter({ hasText: name }).locator('[data-slot=small-ticket]')
  const save = dialog.getByRole('button', { name: 'Save ticket type' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(swatchOf('General admission')).toHaveAttribute('data-look', 'aurora')
  await page.getByRole('button', { name: 'Add ticket type' }).click()
  await expect(look('Gold')).toBeChecked()
  await dialog.getByLabel('Name').fill('VIP')
  await dialog.getByLabel('Price including VAT (EUR)').fill('0')
  await expect(preview).toHaveAttribute('data-look', 'gold')
  await expect(preview).toContainText('Acme')
  await expect(preview).toContainText('VIP')
  await expect(preview.locator('img')).toBeVisible()
  await save.scrollIntoViewIfNeeded()
  await shot('gold-picked-for-you')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(swatchOf('VIP')).toHaveAttribute('data-look', 'gold')
  await shot('added-gold')

  await page
    .getByRole('listitem')
    .filter({ hasText: 'VIP' })
    .getByRole('button', { name: 'Edit' })
    .click()
  await look('Gold').focus()
  for (const name of ['Frost', 'Ember', 'Violet', 'Aurora']) {
    await page.keyboard.press('ArrowDown')
    await expect(look(name)).toBeFocused()
    await expect(look(name)).toBeChecked()
    await expect(preview).toHaveAttribute('data-look', name.toLowerCase())
  }
  await save.scrollIntoViewIfNeeded()
  await shot('aurora-by-keyboard')
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await save.scrollIntoViewIfNeeded()
  await shot('aurora-phone')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(swatchOf('VIP')).toHaveAttribute('data-look', 'aurora')
  await shot('both-aurora')
})

test('editing a Ticket Type keeps what is typed when it is changed, then deleted, elsewhere', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const ticketTypes = await owner.rpc<{ id: string; name: string }[]>('event/ticketTypes', event)
  const ticketTypeId = ticketTypes.find(({ name }) => name === 'VIP')?.id
  const shot = screenshots(page)
  const vip = page.getByRole('listitem').filter({ hasText: 'VIP' })
  const dialog = page.getByRole('dialog')
  const description = dialog.getByLabel('Description')
  const save = dialog.getByRole('button', { name: 'Save ticket type' })
  const reload = dialog.getByRole('button', { name: 'Reload' })

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await vip.getByRole('button', { name: 'Edit' }).click()
  await description.fill('A long draft.')
  await owner.rpc('event/updateTicketType', {
    ...event,
    ticketTypeId,
    version: 0,
    ticketType: {
      ...alwaysOnSale,
      name: 'VIP',
      description: 'Lounge',
      priceCents: 0,
      vatRateBp: 0,
      capacity: 50,
    },
  })
  await refocus(page, 'event/ticketTypes')
  await expect(page.getByText('0 of 50 taken')).toBeAttached()
  await expect(description).toHaveValue('A long draft.')
  await refusalIsInView(page, save, shot, 'change-refused')
  await expect(dialog.getByRole('alert')).toContainText(
    'This ticket type changed since you opened it.',
  )
  await expect(description).toHaveValue('A long draft.')

  await reload.click()
  await expect(description).toHaveValue('Lounge')
  await expect(dialog.getByLabel('Capacity')).toHaveValue('50')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await shot('reloaded')
  await dialog.getByLabel('Capacity').fill('60')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(vip).toContainText('0 of 60 taken')

  await vip.getByRole('button', { name: 'Edit' }).click()
  await expect(dialog.getByLabel('Capacity')).toHaveValue('60')
  await description.fill('Another draft.')
  await addTicketType(owner, org, slug, { name: 'Student', priceCents: 0, vatRateBp: 0 })
  await owner.rpc('event/deleteTicketType', { ...event, ticketTypeId })
  await refocus(page, 'event/ticketTypes')
  await expect(page.getByText('Student')).toBeAttached()
  await expect(description).toHaveValue('Another draft.')
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText(
    'This ticket type was deleted since you opened it.',
  )
  await expect(description).toHaveValue('Another draft.')
  await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await shot('deleted-elsewhere')
  await page.route('**/api/rpc/event/ticketTypes*', (route) => route.fulfill({ status: 500 }), {
    times: 1,
  })
  await reload.click()
  await expect(dialog.getByRole('alert')).toContainText('Something went wrong. Try again.')
  await expect(description).toHaveValue('Another draft.')
  await shot('reload-failed')
  await reload.click()
  await expect(dialog).toHaveCount(0)
  await expect(vip).toHaveCount(0)
})

test('staff see the Ticket Types but cannot change them', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', capacity: 50 })
  await addMember(owner, org, await signInPage(page, 'Stacy Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(page.getByRole('listitem').filter({ hasText: 'General admission' })).toContainText(
    '0 of 50 taken',
  )
  await expect(page.locator('[data-slot=small-ticket]')).toHaveAttribute('data-look', 'aurora')
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add ticket type' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^More actions/ })).toHaveCount(0)
  await shot('read-only')
})

for (const { state, close, reason } of [
  {
    state: 'a Cancelled',
    close: cancelEvent,
    reason: "This Event was cancelled, so it can't be edited.",
  },
  {
    state: 'an ended',
    close: (_owner: ApiPerson, _org: ApiOrg, slug: string) => endEvent(slug),
    reason: "This Event has ended, so it can't be changed.",
  },
]) {
  test(`an owner of ${state} Event sees why its Ticket Types cannot be changed`, async ({
    page,
  }) => {
    const owner = await signInPage(page, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, { title: 'Tech Summit' })
    await publishEvent(owner, org, slug)
    await close(owner, org, slug)
    const shot = screenshots(page)

    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
    await expect(page.getByRole('listitem').filter({ hasText: 'General admission' })).toBeVisible()
    await expect(page.getByText(reason)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add ticket type' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0)
    await expect(menuOf(page, 'General admission')).toHaveCount(0)
    await shot('closed')
  })
}

test('with Stripe connected, an owner prices a Ticket Type, is warned about another currency, and the public page shows the price', async ({
  page,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await connectStripe(org, accountId ?? '')
  const shot = screenshots(page)
  const warning = page.getByText(/Stripe may charge a currency conversion fee \(about 2%\)/)

  await gotoHydrated(page, `/orgs/${org.slug}/events/new`)
  // The form shows the account's currency once Stripe answers, after the page loads.
  await page.waitForLoadState('networkidle')
  const currency = (code: string) => page.getByRole('radio', { name: code })
  const accountCurrency = await page.locator('[name=currency]:checked').inputValue()
  const other = ['EUR', 'GBP', 'USD'].find((code) => code !== accountCurrency) ?? 'GBP'
  await currency(other).check()
  await expect(warning).toContainText(`settles in ${other}`)
  await shot('currency-warning')

  await currency(accountCurrency).check()
  await expect(warning).toHaveCount(0)
  await page.getByLabel('Title').fill('Tech Summit')
  await fillEventTimes(page, { starts: '2099-05-20T09:00', ends: '2099-05-20T17:00' })
  await page.getByLabel('Venue').fill('Megaron')
  await page.getByLabel('Address').fill('Vasilissis Sofias, Athens')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Skip' }).click()
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  const slug = new URL(page.url()).pathname.split('/').at(-1) ?? ''

  await page.getByRole('link', { name: 'Tickets' }).click()
  await page.getByRole('button', { name: 'Add ticket type' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('VIP')
  await dialog.getByLabel(`Price including VAT (${accountCurrency})`).fill('12.50')
  await dialog.getByLabel('VAT rate (%)').fill('19.5')
  await dialog.getByRole('button', { name: 'Save ticket type' }).click()
  await expect(dialog).toHaveCount(0)
  const price = new Intl.NumberFormat('en', {
    style: 'currency',
    currency: accountCurrency,
  }).format(12.5)
  await expect(page.getByRole('listitem').filter({ hasText: 'VIP' })).toContainText(
    `${price} · incl. 19.5% VAT`,
  )
  await shot('priced')

  await publishEvent(owner, org, slug)
  await gotoHydrated(page, `/events/${slug}`)
  const general = page.getByRole('listitem').filter({ hasText: 'General admission' })
  const vip = page.getByRole('listitem').filter({ hasText: 'VIP' })
  await expect(general).toContainText('Free')
  await expect(quantityOf(general, 'General admission')).toBeVisible()
  await expect(vip).toContainText(price)
  await chooseTickets(vip, 'VIP', 1)
  await expect(page.getByRole('button', { name: `Pay ${price}` })).toBeEnabled()
  await shot('public-prices')
})
