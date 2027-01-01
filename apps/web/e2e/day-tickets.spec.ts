import type { Page } from '@playwright/test'
import {
  addMember,
  addPresetQuestion,
  addTicketType,
  createEvent,
  createOrg,
  editEvent,
  moveToDay,
  password,
  personWithPassword,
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
import { gotoHydrated, setOwnClientIp } from './session'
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
  const admits = dialog.getByRole('group', { name: 'What it admits to' })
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

test('at an Event shortened to one day, a ticket shows that day, and one left without any can be given it', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    ...weekend,
    admits: { kind: 'days', days: [friday, saturday] },
  })
  await addTicketType(owner, org, slug, {
    name: 'Saturday',
    ...free,
    admits: { kind: 'days', days: [saturday] },
  })
  await publishEvent(owner, org, slug)
  await editEvent(owner, org, slug, { ...weekend, endsAt: '2100-03-12T17:00' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const admits = dialog.getByRole('group', { name: 'What it admits to' })
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name })
  const save = dialog.getByRole('button', { name: 'Save ticket type' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(row('General admission')).toContainText('Fri 12 Mar')
  await expect(row('General admission')).not.toContainText('Sat 13 Mar')
  await expect(row('Saturday')).toContainText('Sales ended')
  await shot('shortened')
  await row('General admission').getByRole('button', { name: 'Edit' }).click()
  await expect(dialog.getByLabel('Name')).toBeVisible()
  await expect(admits.getByRole('radio', { name: 'Some days' })).toBeChecked()
  await save.click()
  await expect(dialog).toHaveCount(0)

  await row('Saturday').getByRole('button', { name: 'Edit' }).click()
  await expect(admits.getByRole('radio', { name: 'Some days' })).toBeChecked()
  await expect(
    admits.getByRole('checkbox', { name: 'Sat 13 Mar (no longer in the Event)' }),
  ).toBeDisabled()
  await admits.getByRole('checkbox', { name: 'Fri 12 Mar', exact: true }).check()
  await shot('day-left')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(row('Saturday')).toContainText('Fri 12 Mar')
  await expect(row('Saturday')).toContainText('On sale')
})

for (const admission of ['day ticket', 'whole Event']) {
  test(`an Order for the ${admission} is refused when the Event is shortened while the Buyer signs in`, async ({
    page,
    request,
  }) => {
    const ada = await personWithPassword(request, 'Ada')
    await setOwnClientIp(page)
    const owner = await signedInPerson(request, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, {
      ...weekend,
      ...(admission === 'day ticket' ? { admits: { kind: 'days', days: [friday, saturday] } } : {}),
    })
    await addPresetQuestion(owner, org, slug, 'company')
    await publishEvent(owner, org, slug)
    const shot = screenshots(page)

    await gotoHydrated(page, `/events/${slug}`)
    await panel(page)
      .getByRole('button', { name: /Continue|Register/ })
      .click()
    await editEvent(owner, org, slug, { ...weekend, endsAt: '2100-03-12T17:00' })
    await panel(page).getByRole('button', { name: 'Sign in' }).click()
    await panel(page).getByLabel('Email').fill(ada.email)
    await panel(page).getByLabel('Password').fill(password)
    await panel(page).getByRole('button', { name: 'Sign in' }).click()
    await panel(page).getByLabel('Company').fill('Northwind')
    await panel(page).getByRole('button', { name: 'Register' }).click()

    await expect(panel(page).getByRole('alert')).toContainText('This Event changed')
    if (admission === 'day ticket') {
      await expect(panel(page)).toContainText('Fri 12 Mar')
      await expect(panel(page)).not.toContainText('Sat 13 Mar')
    } else {
      await expect(page.locator('main [data-slot=ticket]').first()).toContainText('12Mar')
    }
    await shot('refused')
  })
}

test('an Order sent again with the names it lacked is refused when its ticket lost a day meanwhile', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    ...weekend,
    admits: { kind: 'days', days: [friday, saturday] },
  })
  await publishEvent(owner, org, slug)
  await signInPage(page, 'Ada')
  const shot = screenshots(page)
  const register = panel(page).getByRole('button', { name: 'Register' })

  await gotoHydrated(page, `/events/${slug}`)
  await expect(panel(page)).toContainText('Fri 12 Mar and Sat 13 Mar')
  await editEvent(owner, org, slug, {
    ...weekend,
    endsAt: '2100-03-12T17:00',
    namedTickets: true,
  })
  await register.click()
  await expect(panel(page).getByLabel('Email')).toBeVisible()
  await register.click()

  await expect(panel(page).getByRole('alert')).toContainText('This Event changed')
  await expect(panel(page)).toContainText('Fri 12 Mar')
  await expect(panel(page)).not.toContainText('Sat 13 Mar')
  await shot('refused')

  // Seen now, the remaining day can be bought.
  await register.or(panel(page).getByRole('button', { name: 'Continue · Free' })).click()
  await register.click()
  await expect(panel(page)).toContainText("You're registered")
})

test('the days aren’t asked at an Event of one day', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await page.getByRole('button', { name: 'Add ticket type' }).click()

  await expect(page.getByRole('dialog').getByLabel('Name')).toBeVisible()
  const admits = page.getByRole('group', { name: 'What it admits to' })
  await expect(admits.getByRole('radio')).toHaveCount(2)
  await expect(admits).not.toContainText('Some days')
})

test('staff see which days a ticket is for but can’t change them', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    ...weekend,
    admits: { kind: 'days', days: [friday, sunday] },
  })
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
  await addTicketType(owner, org, slug, {
    name: 'Saturday',
    ...free,
    admits: { kind: 'days', days: [saturday] },
  })
  await addTicketType(owner, org, slug, {
    name: 'Weekend',
    ...free,
    admits: { kind: 'days', days: [saturday, sunday] },
  })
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

test('a Saturday ticket counts down to Saturday in My tickets and on home, also once the Event is on', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, {
    ...weekend,
    admits: { kind: 'days', days: [saturday] },
  })
  await register(await signInPage(page, 'Ada'), slug)
  const shot = screenshots(page)
  const main = page.getByRole('main')

  for (const [day, now, countdown] of [
    ['thursday', '2100-03-11T12:00Z', 'In 2 days'],
    ['friday', '2100-03-12T12:00Z', 'Tomorrow'],
    ['saturday', '2100-03-13T12:00Z', 'Today'],
    ['sunday', '2100-03-14T12:00Z', null],
  ] as const) {
    await page.clock.setFixedTime(new Date(now))
    const showsSaturday = async (name: string) => {
      await expect(main.getByRole('heading', { name: 'Product Weekend' })).toBeVisible()
      await expect(main.locator('dd, p').getByText('Sat 13 Mar', { exact: true })).toBeVisible()
      if (countdown) await expect(main.getByText(countdown, { exact: true })).toBeVisible()
      else await expect(main.getByText(/^(In \d|Tomorrow|Today|Happening now)/)).toHaveCount(0)
      await shot(`${name}-${day}`)
    }
    await gotoHydrated(page, '/my-tickets')
    await expect(main.getByRole('button', { name: 'Show QR code', exact: true })).toBeEnabled()
    await showsSaturday('my-tickets')
    // Within the app, as the server renders home by its own clock.
    await page.getByRole('link', { name: 'Venuta' }).click()
    await expect(main.getByRole('link', { name: 'Event page' })).toBeVisible()
    await showsSaturday('home')
  }
})

test('a ticket whose day is over is no longer sold, while the others are', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, {
    ...weekend,
    title: 'Tech Summit',
    admits: { kind: 'days', days: [friday] },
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
    admits: { kind: 'days', days: ['2099-05-20', '2099-05-22'] },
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

test('a whole-Event Order needs another look at the dates after a move', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, weekend)
  await publishEvent(owner, org, slug)
  await signInPage(page, 'Ada')
  const shot = screenshots(page)
  const register = panel(page).getByRole('button', { name: 'Register' })
  const ticket = page.locator('main [data-slot=ticket]').first()

  await gotoHydrated(page, `/events/${slug}`)
  await expect(ticket).toContainText('12–14Mar')
  await editEvent(owner, org, slug, { ...weekend, endsAt: '2100-03-13T17:00' })
  await register.click()
  await expect(ticket).toContainText('12–13Mar')
  await expect(panel(page).getByRole('alert')).toContainText('Check the new dates and times')
  await shot('after-move')
  await register.click()
  await expect(panel(page)).toContainText("You're registered")
  await shot('registered')
})
