import type { Page } from '@playwright/test'
import {
  addMember,
  addTicketType,
  createEvent,
  createOrg,
  renameEvent,
  setEventImage,
  signedInPerson,
  signInPage,
} from './arrange'
import { eventGroup } from './event-group'
import { closePicker } from './event-times'
import { expect, test } from './fixtures'
import { quadrants } from './image-picker'
import { fitsViewport, layoutShots } from './layout'
import { gotoHydrated, reloadHydrated } from './session'
import { screenshots } from './shots'

test.use({ timezoneId: 'Europe/Athens', viewport: { width: 1280, height: 800 } })

/** The ticket beside the form, with the Event's title and venue below it. */
const live = (page: Page) => page.locator('[data-slot=live-ticket]')
const ticket = (page: Page) => live(page).locator('[data-slot=ticket]')
const onTicket = (page: Page, text: string) => ticket(page).getByText(text, { exact: true })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })

/** New Event, opened at 14:20 in Athens on Saturday 26 December 2026. */
async function newEvent(page: Page) {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind' })
  await page.clock.setFixedTime('2026-12-26T12:20:00Z')
  await gotoHydrated(page, `/orgs/${org.slug}/events/new`)
  return org
}

test('an owner sees the ticket of a new Event take shape while they type', async ({ page }) => {
  await newEvent(page)
  const shot = screenshots(page)

  await expect(ticket(page)).toHaveAttribute('data-look', 'aurora')
  for (const text of ['Northwind', 'General admission', '26', 'Dec', 'Sat · 2026', '3:00 PM GMT+2'])
    await expect(onTicket(page, text)).toBeVisible()
  await expect(live(page)).toContainText('Untitled EventVenue to come')
  await shot('empty')

  await page.getByLabel('Title').fill('Design Assembly')
  await page.getByLabel('Starts').fill('')
  await expect(onTicket(page, '?')).toBeVisible()
  await expect(onTicket(page, 'Date')).toBeVisible()
  await expect(onTicket(page, 'Time')).toBeVisible()
  await closePicker(page)
  await shot('no-date')
  for (const text of ['32 may', '2027-02-30', '3 mar 12000']) {
    await page.getByLabel('Starts').fill(text)
    await expect(onTicket(page, '?')).toBeVisible()
  }
  await page.getByLabel('Starts').fill('20 may 2099')
  for (const text of ['20', 'May', 'Wed · 2099', '3:00 PM GMT+3'])
    await expect(onTicket(page, text)).toBeVisible()
  const time = page.getByRole('combobox', { name: 'Start time' })
  await time.fill('half past')
  await expect(onTicket(page, 'Time')).toBeVisible()
  await expect(onTicket(page, 'May')).toBeVisible()
  await time.fill('9')
  await expect(onTicket(page, '9:00 AM GMT+3')).toBeVisible()
  await closePicker(page)

  await page.getByLabel('Venue').fill('Megaron')
  await expect(live(page)).toContainText('Design AssemblyMegaron')
  await radio(page, 'Online').check()
  await expect(live(page)).toContainText('Design AssemblyOnline')

  await page.getByRole('button', { name: 'Next' }).scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
  await expect(ticket(page)).toBeInViewport({ ratio: 1 })
  await shot('scrolled')

  // An illustration: nothing in it reaches a screen reader.
  await expect(live(page)).toHaveAttribute('aria-hidden', 'true')
})

test('an owner chooses where and in which currency by mouse and by keyboard, and keeps what they typed', async ({
  page,
}) => {
  await newEvent(page)
  const shot = screenshots(page)
  const { keyboard } = page
  const named = page.getByRole('switch', { name: 'Name every ticket' })

  const venue = page.getByLabel('Venue')
  const address = page.getByLabel('Address')
  await venue.fill('Megaron')
  await address.fill('Vasilissis Sofias, Athens')
  expect((await venue.boundingBox())?.y).toBeLessThan((await address.boundingBox())?.y ?? 0)
  await expect(radio(page, 'In person')).toBeChecked()

  await radio(page, 'In person').focus()
  await keyboard.press('ArrowRight')
  await expect(radio(page, 'Online')).toBeChecked()
  await expect(radio(page, 'Online')).toBeFocused()
  await expect(venue).toHaveCount(0)
  await page.getByLabel('Join link').fill('https://meet.example.com/summit')
  await shot('online')
  await page.getByText('In person', { exact: true }).click()
  await expect(venue).toHaveValue('Megaron')
  await expect(address).toHaveValue('Vasilissis Sofias, Athens')
  await page.getByText('Online', { exact: true }).first().click()
  await expect(page.getByLabel('Join link')).toHaveValue('https://meet.example.com/summit')

  await expect(eventGroup(page, 'Tickets')).toContainText('€EUR£GBP$USD')
  await radio(page, 'EUR').focus()
  await keyboard.press('ArrowRight')
  await expect(radio(page, 'GBP')).toBeChecked()
  await keyboard.press('ArrowLeft')
  await keyboard.press('ArrowLeft')
  await expect(radio(page, 'USD')).toBeChecked()
  await keyboard.press('Tab')
  await expect(named).toBeFocused()
  await keyboard.press('Space')
  await expect(named).toBeChecked()
  await shot('chosen')
  await page.getByText('Name every ticket').click()
  await expect(named).not.toBeChecked()
})

test('an owner cancels a new Event and is back at the Events', async ({ page }) => {
  const org = await newEvent(page)
  await page.getByLabel('Title').fill('Design Assembly')
  const cancel = page.getByRole('link', { name: 'Cancel' })
  const next = page.getByRole('button', { name: 'Next' })
  expect((await cancel.boundingBox())?.x).toBeLessThan((await next.boundingBox())?.x ?? 0)
  await cancel.click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}/events$`))
  await expect(page.getByText('No Events yet.')).toBeVisible()
})

test('an admin editing an Event sees its first Ticket Type and banner on the ticket, with what they type', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const slug = await createEvent(owner, org, { title: 'Tech Summit', look: 'ember' })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await expect(ticket(page)).toHaveAttribute('data-look', 'ember')
  await expect(onTicket(page, 'General admission')).toBeVisible()
  await expect(onTicket(page, '9:00 AM GMT+3')).toBeVisible()
  await expect(ticket(page).locator('img')).toHaveCount(0)
  await expect(live(page)).toContainText('Tech SummitMegaron')

  await setEventImage(owner, org, slug, 'banner', await quadrants(page, undefined, [800, 800]))
  await reloadHydrated(page)
  const banner = ticket(page).locator('img')
  await expect(banner).toBeVisible()
  await expect.poll(() => banner.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(800)
  await page.getByLabel('Title').fill('Tech Summit 2099')
  await page.getByLabel('Starts').fill('')
  await closePicker(page)
  await expect(onTicket(page, '?')).toBeVisible()
  await expect(banner).toBeVisible()
  await shot('banner-no-date')
  await page.getByLabel('Starts').fill('21 may 2099')
  await closePicker(page)
  await expect(onTicket(page, '21')).toBeVisible()
  await expect(live(page)).toContainText('Tech Summit 2099')
  await shot('typed')

  await renameEvent(owner, org, slug, 'Tech Summit by Olive')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(live(page)).toContainText('Tech Summit by Olive')
  await expect(onTicket(page, '20')).toBeVisible()
})

test('New Event and Details fit a phone, without the ticket', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  for (const [name, path] of [
    ['new', 'new'],
    ['details', `${slug}/details`],
  ] as const) {
    await page.setViewportSize({ width: 1280, height: 800 })
    await gotoHydrated(page, `/orgs/${org.slug}/events/${path}`)
    await expect(eventGroup(page)).toHaveText([/^About/, /^When/, /^Where/, /^Tickets/])
    await expect(page.locator('main [data-slot=card]')).toHaveCount(1)
    await expect(ticket(page)).toBeVisible()
    await layoutShots(page, shot, name)
    await expect(ticket(page)).toBeHidden()
    await radio(page, 'Online').check()
    await fitsViewport(page)
  }
})
