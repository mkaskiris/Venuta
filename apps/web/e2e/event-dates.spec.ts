import type { Locator, Page } from '@playwright/test'
import { createEvent, createOrg, signInPage } from './arrange'
import { closePicker, fillEventTimes } from './event-times'
import { expect, test } from './fixtures'
import { fitsViewport, settled } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test.use({ timezoneId: 'Europe/Athens' })

const calendar = (page: Page) => page.getByRole('dialog', { name: 'Choose a date' })
const day = (page: Page, date: string) => calendar(page).locator(`[data-day="${date}"]`)
const starts = (page: Page) => page.getByLabel('Starts')
const ends = (page: Page) => page.getByLabel('Ends')
const startTime = (page: Page) => page.getByRole('combobox', { name: 'Start time' })
const endTime = (page: Page) => page.getByRole('combobox', { name: 'End time' })
const zone = (page: Page) => page.getByRole('main').getByLabel('Time zone')
/** The time zones on show. A native select's options have the same role. */
const zones = (page: Page) => page.getByRole('dialog', { name: 'Time zone' }).getByRole('option')
const zoneSearch = (page: Page) => page.getByPlaceholder('Search a city, region or offset')

/** New Event, opened at 14:20 in Athens on Saturday 26 December 2026. */
async function newEvent(page: Page) {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await page.clock.setFixedTime('2026-12-26T12:20:00Z')
  await gotoHydrated(page, `/orgs/${org.slug}/events/new`)
}

test('an owner types the dates and times of a new Event, which starts today', async ({ page }) => {
  await newEvent(page)
  const shot = screenshots(page)
  await expect(starts(page)).toHaveValue('Sat, 26 Dec 2026')
  await expect(startTime(page)).toHaveValue('15:00')
  await expect(ends(page)).toHaveValue('Sat, 26 Dec 2026')
  await expect(endTime(page)).toHaveValue('17:00')
  await zone(page).scrollIntoViewIfNeeded()
  await shot('today')

  await starts(page).click()
  await expect(day(page, '2026-12-26')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.type('3 mar 2028')
  await expect(starts(page)).toHaveValue('3 mar 2028')
  await expect(calendar(page).getByText('March 2028')).toBeVisible()
  await expect(day(page, '2028-03-03')).toHaveAttribute('aria-selected', 'true')
  await settled(page)
  await shot('typed-date')
  await page.keyboard.press('Tab')
  await expect(calendar(page)).toHaveCount(0)
  await expect(starts(page)).toHaveValue('Fri, 3 Mar 2028')
  await expect(ends(page)).toHaveValue('Fri, 3 Mar 2028')

  await expect(startTime(page)).toBeFocused()
  await page.keyboard.type('6:50pm')
  const nearest = page.getByRole('option', { name: '18:30' })
  await expect(nearest).toHaveAttribute('data-highlighted')
  await expect(nearest).toBeInViewport()
  await settled(page)
  await shot('typed-time')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(startTime(page)).toHaveValue('18:50')
  await expect(endTime(page)).toHaveValue('20:50')

  // Without a year, an end is the next such date after the start.
  await ends(page).fill('2 mar')
  await ends(page).press('Enter')
  await expect(calendar(page)).toHaveCount(0)
  await expect(ends(page)).toHaveValue('Fri, 2 Mar 2029')
  await starts(page).fill('4/3/2028')
  await closePicker(page)
  await expect(ends(page)).toHaveValue('Sat, 3 Mar 2029')
})

test('an owner picks the days from the calendar and the times from the list', async ({ page }) => {
  await newEvent(page)
  const shot = screenshots(page)
  await starts(page).click()
  await calendar(page).getByRole('button', { name: 'Next month' }).click()
  await day(page, '2027-01-12').getByRole('button').click()
  await expect(starts(page)).toHaveValue('Tue, 12 Jan 2027')
  await expect(starts(page)).toBeFocused()
  await expect(calendar(page)).toHaveCount(0)

  await ends(page).click()
  await expect(day(page, '2027-01-11').getByRole('button')).toBeDisabled()
  await expect(day(page, '2027-01-12').getByRole('button')).toBeEnabled()
  await day(page, '2027-01-15').getByRole('button').click()
  await expect(ends(page)).toHaveValue('Fri, 15 Jan 2027')

  await starts(page).click()
  await day(page, '2027-01-14').hover()
  const colorOf = (date: string) =>
    day(page, date).evaluate((cell) => getComputedStyle(cell).backgroundColor)
  const outside = await colorOf('2027-01-16')
  for (const date of ['2027-01-13', '2027-01-14']) expect(await colorOf(date)).not.toBe(outside)
  for (const date of ['2027-01-12', '2027-01-15'])
    await expect(day(page, date).getByRole('button')).toHaveCSS('background-image', /gradient/)
  await settled(page)
  await shot('days-from-start-to-end')

  await endTime(page).click()
  await expect(calendar(page)).toHaveCount(0)
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(48)
  await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toHaveText(
    '17:00',
  )
  await settled(page)
  await shot('half-hours')
  await page.getByRole('option', { name: '18:30' }).click()
  await expect(endTime(page)).toHaveValue('18:30')
  await expect(endTime(page)).toBeFocused()
  await expect(page.getByRole('listbox')).toHaveCount(0)
})

test('a date that does not exist stays as typed, with a hint, and leaves the end alone', async ({
  page,
}) => {
  await newEvent(page)
  const shot = screenshots(page)
  const hint = /Try a date like 12 Jan 2027$/
  await starts(page).fill('31 feb')
  await expect(page.getByText(hint)).toHaveCount(0)
  await closePicker(page)
  await expect(starts(page)).toHaveValue('31 feb')
  await expect(starts(page)).toHaveAccessibleDescription(hint)
  await expect(starts(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(ends(page)).toHaveValue('Sat, 26 Dec 2026')
  await zone(page).scrollIntoViewIfNeeded()
  await shot('not-a-date')

  await starts(page).fill('')
  await closePicker(page)
  await expect(page.getByText(hint)).toHaveCount(0)
  await expect(ends(page)).toHaveValue('Sat, 26 Dec 2026')
  // The start last held 26 December, so the end moves two days.
  await starts(page).fill('28 dec')
  await closePicker(page)
  await expect(ends(page)).toHaveValue('Mon, 28 Dec 2026')

  await startTime(page).fill('25:00')
  await closePicker(page)
  await expect(startTime(page)).toHaveValue('25:00')
  await expect(startTime(page)).toHaveAccessibleDescription(/Try a time like 18:30$/)
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(startTime(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(starts(page)).not.toHaveAttribute('aria-invalid')
})

test('the end follows the start only once it is a date, however it is typed', async ({ page }) => {
  await newEvent(page)
  const { keyboard } = page
  await fillEventTimes(page, { starts: '2028-03-03T15:00' })
  await expect(ends(page)).toHaveValue('Fri, 3 Mar 2028')

  // Backspace passes "Fri, 3 Mar 20" and "Fri, 3 Mar", which are dates too.
  await starts(page).focus()
  await keyboard.press('End')
  for (const _ of 'Fri, 3 Mar 2028') await keyboard.press('Backspace')
  await expect(starts(page)).toHaveValue('')
  await expect(ends(page)).toHaveValue('Fri, 3 Mar 2028')
  await keyboard.type('5 marhc')
  await closePicker(page)
  await expect(ends(page)).toHaveValue('Fri, 3 Mar 2028')
  await starts(page).focus()
  await keyboard.press('ControlOrMeta+a')
  await keyboard.type('5 mar 2028')
  await closePicker(page)
  await expect(ends(page)).toHaveValue('Sun, 5 Mar 2028')

  // A picked day stands, so clearing it right after leaves the end where the pick put it.
  await starts(page).click()
  await day(page, '2028-03-08').getByRole('button').click()
  await expect(ends(page)).toHaveValue('Wed, 8 Mar 2028')
  await starts(page).fill('')
  await expect(ends(page)).toHaveValue('Wed, 8 Mar 2028')

  // An end entered while the start can't be read stays as entered.
  await ends(page).fill('12 mar 2028')
  await closePicker(page)
  await starts(page).pressSequentially('10 mar 2028')
  await closePicker(page)
  await expect(ends(page)).toHaveValue('Sun, 12 Mar 2028')
})

/** Replaces the text of `field` key by key, and leaves it. */
async function retype(page: Page, field: Locator, text: string) {
  await field.focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(text)
  await closePicker(page)
}

/** The end as the form shows it. */
async function endsAt(page: Page, date: string, time: string) {
  await expect(ends(page)).toHaveValue(date)
  await expect(endTime(page)).toHaveValue(time)
}

test('a new start time moves the end by as much, past midnight too, and the end never moves the start', async ({
  page,
}) => {
  await newEvent(page)
  const shot = screenshots(page)
  await zone(page).scrollIntoViewIfNeeded()
  await startTime(page).click()
  await page.getByRole('option', { name: '18:30' }).click()
  await endsAt(page, 'Sat, 26 Dec 2026', '20:30')
  await settled(page)
  await shot('picked-later')

  // "1000" passes "1" and "10", which are times too.
  await retype(page, startTime(page), '1000')
  await expect(startTime(page)).toHaveValue('10:00')
  await endsAt(page, 'Sat, 26 Dec 2026', '12:00')
  await shot('typed-earlier')

  await retype(page, startTime(page), '22:45')
  await endsAt(page, 'Sun, 27 Dec 2026', '00:45')
  await shot('past-midnight')
  await retype(page, startTime(page), '6:50pm')
  await endsAt(page, 'Sat, 26 Dec 2026', '20:50')

  await retype(page, endTime(page), '9')
  await retype(page, ends(page), '30 dec')
  await endsAt(page, 'Wed, 30 Dec 2026', '09:00')
  await expect(starts(page)).toHaveValue('Sat, 26 Dec 2026')
  await expect(startTime(page)).toHaveValue('18:50')

  // An end that can't be read stays as typed.
  await retype(page, endTime(page), 'late')
  await retype(page, startTime(page), '23:00')
  await endsAt(page, 'Wed, 30 Dec 2026', 'late')
})

test('a start that cannot be read leaves the end, which then moves by the whole change', async ({
  page,
}) => {
  await newEvent(page)
  await retype(page, startTime(page), '25:00')
  await endsAt(page, 'Sat, 26 Dec 2026', '17:00')
  await retype(page, startTime(page), '18:30')
  await endsAt(page, 'Sat, 26 Dec 2026', '20:30')

  // Backspace passes "18:3" and "18", and "18" is a time too.
  await startTime(page).focus()
  await page.keyboard.press('End')
  for (const _ of '18:30') await page.keyboard.press('Backspace')
  await closePicker(page)
  await expect(startTime(page)).toHaveValue('')
  await endsAt(page, 'Sat, 26 Dec 2026', '20:30')

  // The date moves the end by its own change meanwhile, and the time by its own once it is back.
  await retype(page, starts(page), '28 dec')
  await endsAt(page, 'Mon, 28 Dec 2026', '20:30')
  await retype(page, startTime(page), '23:30')
  await endsAt(page, 'Tue, 29 Dec 2026', '01:30')

  // The other way round: the time changes twice while the date can't be read.
  await retype(page, starts(page), '31 feb')
  await retype(page, startTime(page), '20:00')
  await endsAt(page, 'Mon, 28 Dec 2026', '22:00')
  await retype(page, startTime(page), 'noon')
  await endsAt(page, 'Mon, 28 Dec 2026', '22:00')
  await retype(page, startTime(page), '21:00')
  await retype(page, starts(page), '30 dec')
  await endsAt(page, 'Wed, 30 Dec 2026', '23:00')

  // An end entered while the start time can't be read stays as entered.
  await retype(page, startTime(page), 'noon')
  await retype(page, endTime(page), '22:00')
  await retype(page, startTime(page), '20:00')
  await endsAt(page, 'Wed, 30 Dec 2026', '22:00')
})

test('an end in the past loses its error when a new start time moves it', async ({ page }) => {
  await newEvent(page)
  await retype(page, startTime(page), '12:00')
  await endsAt(page, 'Sat, 26 Dec 2026', '14:00')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(ends(page)).toHaveAccessibleDescription('This is in the past')
  await retype(page, startTime(page), '13:00')
  await endsAt(page, 'Sat, 26 Dec 2026', '15:00')
  await expect(ends(page)).not.toHaveAttribute('aria-invalid')
  await expect(endTime(page)).not.toHaveAttribute('aria-invalid')
})

test('an owner searches for the time zone, whose offset follows the start date', async ({
  page,
}) => {
  await newEvent(page)
  const shot = screenshots(page)
  await expect(zone(page)).toHaveText('Athens GMT+2')
  await fillEventTimes(page, { starts: '2027-07-01T18:00' })
  await expect(zone(page)).toHaveText('Athens GMT+3')
  await startTime(page).fill('')
  await expect(zone(page)).toHaveText('Athens GMT+3')
  await startTime(page).fill('18:00')

  await zone(page).click()
  await expect(zoneSearch(page)).toBeFocused()
  await expect(zones(page).first()).toHaveText('Athens Europe GMT+3')
  await settled(page)
  await shot('time-zones')
  await zoneSearch(page).fill('new y')
  await expect(zones(page)).toHaveText(['New York America GMT-4'])
  await settled(page)
  await shot('new-y')
  await zones(page).click()
  await expect(zone(page)).toHaveText('New York GMT-4')
  await expect(zone(page)).toBeFocused()
  // The times stay as typed.
  await expect(startTime(page)).toHaveValue('18:00')

  await zone(page).click()
  await zoneSearch(page).fill('+5:30')
  await expect(zones(page)).toHaveText([/^Kolkata Asia/, /^Colombo Asia/])
  await zoneSearch(page).fill('atlantis')
  await expect(page.getByText('No time zone found')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(zone(page)).toHaveText('New York GMT-4')
})

for (const { width, colorScheme } of [
  { width: 1280, colorScheme: 'light' },
  { width: 390, colorScheme: 'dark' },
] as const) {
  test(`an owner sets the dates by keyboard alone on a ${width}px wide screen`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.emulateMedia({ colorScheme })
    await newEvent(page)
    const { keyboard } = page
    const shot = screenshots(page)
    /** What is open lies within the screen. */
    const fits = async (name: string) => {
      await settled(page)
      await fitsViewport(page)
      await expect(page.locator('[data-slot=popover-content]')).toBeInViewport({ ratio: 1 })
      await shot(name)
    }

    await starts(page).focus()
    await keyboard.press('ArrowDown')
    await expect(day(page, '2026-12-26').getByRole('button')).toBeFocused()
    await keyboard.press('ArrowDown')
    await expect(day(page, '2027-01-02').getByRole('button')).toBeFocused()
    await fits('calendar')
    await keyboard.press('Escape')
    await expect(calendar(page)).toHaveCount(0)
    await expect(starts(page)).toBeFocused()
    await expect(starts(page)).toHaveValue('Sat, 26 Dec 2026')
    await keyboard.press('ArrowDown')
    await keyboard.press('ArrowRight')
    await keyboard.press('Enter')
    await expect(starts(page)).toHaveValue('Sun, 27 Dec 2026')
    await expect(starts(page)).toBeFocused()

    await keyboard.press('Tab')
    await expect(startTime(page)).toBeFocused()
    await keyboard.press('ArrowDown')
    await keyboard.press('ArrowDown')
    await expect(startTime(page)).toHaveAttribute('aria-activedescendant', /.+/)
    await fits('times')
    await keyboard.press('Escape')
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await expect(startTime(page)).toHaveValue('15:00')
    await keyboard.press('ArrowDown')
    await keyboard.press('ArrowUp')
    await keyboard.press('Enter')
    await expect(startTime(page)).toHaveValue('14:30')
    await expect(startTime(page)).toBeFocused()

    await zone(page).focus()
    await keyboard.press('Enter')
    await expect(zoneSearch(page)).toBeFocused()
    await fits('time-zones')
    await keyboard.press('Escape')
    await expect(zoneSearch(page)).toHaveCount(0)
    await expect(zone(page)).toBeFocused()
    await keyboard.press('Enter')
    await keyboard.type('america gmt')
    await expect(page.getByText('No time zone found')).toBeVisible()
    await zoneSearch(page).fill('lon')
    await expect(zones(page).nth(1)).toHaveText('London Europe GMT')
    await keyboard.press('ArrowDown')
    await keyboard.press('Enter')
    await expect(zone(page)).toHaveText('London GMT')
  })
}

test("an Event's saved dates and unlisted time zone show, and saving sends the same", async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const times = {
    startsAt: '2099-05-20T18:45',
    endsAt: '2099-05-21T01:10',
    timeZone: 'Asia/Kolkata',
  }
  const slug = await createEvent(owner, org, { title: 'Tech Summit', ...times })
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  expect(await page.evaluate(() => Intl.supportedValuesOf('timeZone'))).not.toContain(
    times.timeZone,
  )
  await expect(starts(page)).toHaveValue('Wed, 20 May 2099')
  await expect(startTime(page)).toHaveValue('18:45')
  await expect(ends(page)).toHaveValue('Thu, 21 May 2099')
  await expect(endTime(page)).toHaveValue('01:10')
  await expect(zone(page)).toHaveText('Kolkata GMT+5:30')
  await zone(page).scrollIntoViewIfNeeded()
  await screenshots(page)('details')

  await retype(page, startTime(page), '1730')
  await endsAt(page, 'Wed, 20 May 2099', '23:55')
  await retype(page, startTime(page), '18:45')
  await endsAt(page, 'Thu, 21 May 2099', '01:10')

  // Opened and left, which writes the same date back.
  await starts(page).click()
  await startTime(page).click()
  await zone(page).click()
  await page.keyboard.press('Enter')
  const sent = page.waitForRequest('**/api/rpc/event/update')
  await page.getByRole('button', { name: 'Save' }).click()
  expect((await sent).postDataJSON().json.event).toMatchObject(times)
  await expect(page.getByText('Event saved.')).toBeVisible()
})
