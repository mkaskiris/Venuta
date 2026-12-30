import type { Page } from '@playwright/test'
import {
  addMember,
  addSession,
  createEvent,
  createOrg,
  publishEvent,
  register,
  showAgenda,
  signedInPerson,
  signInPage,
  ticketsAtDoor,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { openScanner, showCode } from './scan'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const workshop = {
  title: 'Prototyping with real customers workshop',
  day: 1,
  startsAt: '10:00',
  endsAt: '12:00',
}
const lunch = { title: 'Lunch', day: 1, startsAt: '12:30', endsAt: '13:30', entry: 'open' as const }
const phone = { width: 390, height: 844 }

const session = (page: Page) => page.getByLabel('Who to show')
const seat = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name })

test('staff pick a Session, scan its tickets and see the count go up, then find people by name', async ({
  page,
  request,
}) => {
  await page.setViewportSize(phone)
  const { url, named } = await ticketsAtDoor(page, request, {}, [workshop, lunch])
  const shot = screenshots(page)
  await showCode(page, named)
  const dialog = await openScanner(page, url)
  const door = dialog.getByLabel('Check in at')
  await expect(door.locator('option')).toHaveText([
    'Entrance',
    'Prototyping with real customers workshop · 10:00 AM – 12:00 PM',
  ])
  await expect(door).toHaveValue('')
  // The camera sees the code at once, so the entrance has it already.
  await expect(dialog).toContainText('1 of 2 checked in')
  await shot('entrance')

  await door.selectOption({ index: 1 })
  await expect(dialog.getByText('Checked in', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('alert')).toContainText('Ada Buyer')
  await expect(dialog).toContainText('1 of 2 checked in')
  await fitsViewport(page)
  await shot('checked-in-at-session')

  await dialog.getByRole('button', { name: "Undo Ada Buyer's check-in" }).click()
  await expect(dialog).toContainText('Check-in undone')
  await expect(dialog).toContainText('0 of 2 checked in')
  await shot('undone')
  const next = dialog.getByRole('button', { name: 'Scan next' })
  await next.click()
  await expect(dialog).toContainText('1 of 2 checked in')
  await next.click()
  await expect(dialog).toContainText(/Already checked in at .*GMT\+9/)
  await shot('second-scan')

  await dialog.getByRole('button', { name: 'Search manually' }).click()
  await expect(page.getByLabel('Find an attendee or buyer')).toBeFocused()
  await expect(page.getByRole('heading', { name: workshop.title })).toBeVisible()
  await page.getByRole('button', { name: 'Check in Unassigned' }).click()
  await expect(page.getByRole('status')).toHaveText('2 of 2 checked in')
  await fitsViewport(page)
  await shot('list-on-phone')

  // Opened from its list, the scanner is at that Session's door.
  await page.getByRole('button', { name: 'Scan tickets' }).click()
  await expect(door).not.toHaveValue('')
  await expect(dialog).toContainText(/Already checked in at/)
})

test('staff turn away a ticket without a place in a Session that has a limit', async ({
  page,
  request,
}) => {
  await page.setViewportSize(phone)
  const { url, unnamed } = await ticketsAtDoor(page, request, {}, [{ ...workshop, places: 1 }])
  await showCode(page, unnamed)
  const shot = screenshots(page)
  const dialog = await openScanner(page, url)
  await dialog.getByLabel('Check in at').selectOption({ index: 1 })
  await expect(dialog.getByRole('alert')).toHaveText('No place in this session')
  await expect(dialog).toContainText('0 of 1 checked in')
  await shot('no-place')
})

test('an admin opens who chose a Session from the agenda, checks them in and undoes it', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Product Craft Days' })
  await publishEvent(owner, org, slug)
  const { id } = await addSession(owner, org, slug, { ...workshop, places: 18 })
  await addSession(owner, org, slug, lunch)
  await showAgenda(owner, org, slug)
  await register(owner, slug, 2)
  await addMember(owner, org, await signInPage(page, 'Ada Admin'), 'admin')
  const shot = screenshots(page)
  const count = page.getByRole('status')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  // Nobody chooses lunch.
  await expect(page.getByRole('link', { name: /See who chose/ })).toHaveCount(1)
  await shot('agenda')
  await page.getByRole('link', { name: `See who chose ${workshop.title}` }).click()
  await expect(page.getByRole('heading', { name: workshop.title })).toBeVisible()
  await expect(count).toHaveText('0 of 2 checked in')
  await expect(seat(page, 'Unassigned')).toContainText(`Bought by Olive Owner (${owner.email})`)
  await expect(seat(page, 'Unassigned')).toContainText('General admission')
  await page.getByRole('button', { name: 'Check in Olive Owner' }).click()
  await expect(count).toHaveText('1 of 2 checked in')
  await expect(page.getByRole('button', { name: "Undo Olive Owner's check-in" })).toBeVisible()
  await shot('who-chose-it')

  // The ticket is locked, and keeps the Session, until the Check-in is undone.
  await page.getByRole('button', { name: 'Sessions of Olive Owner' }).click()
  const choice = page.getByRole('dialog').getByRole('checkbox')
  await expect(choice).toBeDisabled()
  await expect(page.getByRole('dialog')).toContainText('Checked in')
  await shot('keeps-the-session')
  await page.keyboard.press('Escape')
  await session(page).selectOption('Everyone')
  await expect(page.getByRole('heading', { name: 'Attendees' })).toBeVisible()
  await expect(count).toHaveText('0 of 2 checked in')
  const olive = page.getByRole('row').filter({ hasText: `Checked in at ${workshop.title}` })
  await expect(olive).toContainText("It can't be cancelled while checked in.")
  await expect(olive.getByRole('button', { name: 'More actions for Olive Owner' })).toHaveCount(0)
  await shot('everyone')

  await session(page).selectOption(id)
  await page.getByRole('button', { name: "Undo Olive Owner's check-in" }).click()
  await expect(count).toHaveText('0 of 2 checked in')
  await expect(page.getByRole('button', { name: 'Check in Olive Owner' })).toBeVisible()
  await shot('list-undone')
})

test('a link to a Session that is gone says so instead of listing everyone', async ({
  page,
  request,
}) => {
  const { url } = await ticketsAtDoor(page, request, {}, [workshop])
  await gotoHydrated(page, `${url}?session=gone`)
  await expect(page.getByText("This Session isn't on the agenda any more.")).toBeVisible()
  await expect(page.getByRole('button', { name: /^Check in/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Show everyone' }).click()
  await expect(page.getByRole('button', { name: 'Check in Ada Buyer' })).toBeVisible()
})
