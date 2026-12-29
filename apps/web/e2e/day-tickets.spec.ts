import type { Page } from '@playwright/test'
import {
  addMember,
  addTicketType,
  createEvent,
  createOrg,
  editEvent,
  moveToDay,
  publishEvent,
  publishedEvent,
  register,
  signedInPerson,
  signInPage,
  ticketsAtDoor,
} from './arrange'
import { chooseTickets, panel } from './buying'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { openScanner, showCode } from './scan'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const phone = { width: 390, height: 844 }
// Friday to Sunday.
const weekend = {
  title: 'Product Weekend',
  startsAt: '2100-03-12T09:00',
  endsAt: '2100-03-14T17:00',
}
const [friday, saturday, sunday] = ['2100-03-12', '2100-03-13', '2100-03-14'] as const
const free = { priceCents: 0, vatRateBp: 0 }

test('an owner sells a ticket for some of the days, and can only add days once it has sold', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, weekend)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const admits = dialog.getByRole('group', { name: 'Admits to' })
  const day = (name: string) => admits.getByRole('checkbox', { name })
  const save = dialog.getByRole('button', { name: 'Save ticket type' })
  const row = page.getByRole('listitem').filter({ hasText: 'General admission' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await row.getByRole('button', { name: 'Edit' }).click()
  await expect(admits.getByRole('radio', { name: 'The whole Event' })).toBeChecked()
  await expect(admits.getByRole('checkbox')).toHaveCount(0)
  await admits.scrollIntoViewIfNeeded()
  await shot('whole-event')

  await admits.getByRole('radio', { name: 'Some days' }).check()
  await expect(admits.getByRole('checkbox')).toHaveCount(3)
  await save.click()
  await expect(admits).toContainText('Pick at least one day')
  await shot('no-day-refused')

  await day('Sat 13 Mar').check()
  await expect(admits).not.toContainText('Pick at least one day')
  await expect(dialog.locator('[data-slot=ticket]')).toContainText('13Mar')
  await shot('saturday')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(row).toContainText('Sat 13 Mar')
  await shot('saved')

  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada'), slug)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await row.getByRole('button', { name: 'Edit' }).click()
  await expect(admits.getByRole('radio', { name: 'The whole Event' })).toBeDisabled()
  await expect(day('Sat 13 Mar')).toBeDisabled()
  await expect(admits).toContainText('you can add days but not take them away')
  await day('Sun 14 Mar').check()
  await shot('sold-adding-sunday')
  await page.setViewportSize(phone)
  await fitsViewport(page)
  await shot('sold-adding-sunday-on-a-phone')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(row).toContainText('Sat 13 Mar and Sun 14 Mar')
})

test('a shortened Event marks the days it lost, and its tickets show those left', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { ...weekend, dates: [friday, saturday] })
  await publishEvent(owner, org, slug)
  await editEvent(owner, org, slug, { ...weekend, endsAt: '2100-03-12T17:00' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await page.getByRole('main').getByRole('button', { name: 'Edit' }).click()
  await expect(dialog.getByRole('checkbox', { name: 'Fri 12 Mar', exact: true })).toBeChecked()
  await expect(
    dialog.getByRole('checkbox', { name: 'Sat 13 Mar (no longer in the Event)' }),
  ).toBeChecked()
  await shot('lost-day')

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.locator('main [data-slot=ticket]').first()).toContainText('12Mar')
  await expect(panel(page)).toContainText('Fri 12 Mar')
  await expect(panel(page)).not.toContainText('Sat 13 Mar')
  await shot('days-left')
})

test('the days aren’t asked at an Event of one day', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await page.getByRole('button', { name: 'Add ticket type' }).click()

  await expect(page.getByRole('dialog').getByLabel('Name')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Admits to' })).toHaveCount(0)
})

test('staff see which days a ticket is for but can’t change them', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { ...weekend, dates: [friday, sunday] })
  await addMember(owner, org, await signInPage(page, 'Stan Staff'), 'staff')
  const shot = screenshots(page)
  const row = page.getByRole('listitem').filter({ hasText: 'General admission' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)

  await expect(row).toContainText('Fri 12 Mar and Sun 14 Mar')
  await expect(row.getByRole('button')).toHaveCount(0)
  await shot('staff')
})

test('a person buys a Saturday ticket and sees its date in My tickets', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, weekend)
  await addTicketType(owner, org, slug, { name: 'Saturday', ...free, dates: [saturday] })
  await addTicketType(owner, org, slug, { name: 'Weekend', ...free, dates: [saturday, sunday] })
  await publishEvent(owner, org, slug)
  await signInPage(page, 'Ada')
  const shot = screenshots(page)
  const ticket = (name: string) =>
    page.locator('main [data-slot=ticket]').filter({ hasText: name }).first()

  await gotoHydrated(page, `/events/${slug}`)
  await expect(panel(page).getByRole('listitem').filter({ hasText: 'Weekend' })).toContainText(
    'Sat 13 Mar and Sun 14 Mar',
  )
  await expect(ticket('General admission')).toContainText('12–14Mar')
  await expect(ticket('Saturday')).toContainText('13Mar')
  await expect(ticket('Weekend')).toContainText('13–14Mar')
  await shot('event-page')

  await chooseTickets(panel(page), 'Saturday', 1)
  await expect(ticket('Saturday')).toContainText('Sat · 2100')
  await shot('saturday-chosen')
  await panel(page).getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText("You're registered").first()).toBeVisible()

  await gotoHydrated(page, '/my-tickets')
  await expect(ticket('Saturday')).toContainText('13Mar')
  await expect(ticket('Saturday')).toContainText('Sat · 2100')
  await expect(
    page.getByRole('radio', { name: 'Product Weekend, Sat 13 Mar', exact: true }),
  ).toBeVisible()
  await shot('my-tickets')
  await page.setViewportSize(phone)
  await fitsViewport(page)
  await shot('my-tickets-on-a-phone')
})

test('a ticket whose day is over is no longer sold, while the others are', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, {
    ...weekend,
    title: 'Tech Summit',
    dates: [friday],
  })
  await moveToDay(slug, 3)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)

  await expect(panel(page).getByRole('button', { name: 'Sales ended' })).toBeDisabled()
  await shot('sales-ended')
})

/** Two tickets for the first and last day of a three-day Event, of which today is Day `day`. */
async function atDoorOnDay(page: Page, request: Parameters<typeof ticketsAtDoor>[1], day: number) {
  const door = await ticketsAtDoor(page, request, {
    endsAt: '2099-05-22T17:00',
    dates: ['2099-05-20', '2099-05-22'],
  })
  await moveToDay(door.slug, day)
  await page.setViewportSize(phone)
  return door
}

test('a scan names the days the ticket is for', async ({ page, request }) => {
  const { url, named } = await atDoorOnDay(page, request, 3)
  await showCode(page, named)
  const shot = screenshots(page)

  const dialog = await openScanner(page, url)

  await expect(dialog.getByText('Checked in', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('alert')).toContainText(/\w{3} \d+ \w+ and \w{3} \d+ \w+/)
  await shot('checked-in')
})

test('a ticket for other days is refused at the entrance, scanned or picked by hand', async ({
  page,
  request,
}) => {
  const { url, named } = await atDoorOnDay(page, request, 0)
  await showCode(page, named)
  const shot = screenshots(page)
  const refusal = /Not for today\. This ticket is for \w{3} \d+ \w+ and \w{3} \d+ \w+\./

  const dialog = await openScanner(page, url)
  await expect(dialog.getByRole('alert')).toContainText(refusal)
  await expect(dialog).toContainText('0 of 2 checked in')
  await shot('scan-refused')

  await dialog.getByRole('button', { name: 'Search manually' }).click()
  await page.getByRole('button', { name: 'Check in Ada Buyer' }).click()
  await expect(page.getByRole('alert')).toContainText(refusal)
  await expect(page.getByRole('button', { name: 'Check in Ada Buyer' })).toBeVisible()
  await page.getByRole('alert').scrollIntoViewIfNeeded()
  await shot('by-hand-refused')
})
