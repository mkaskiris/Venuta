import type { APIRequestContext, Page } from '@playwright/test'
import {
  type ApiOrg,
  type ApiPerson,
  addMember,
  addPresetQuestion,
  cancelTicket,
  checkIn,
  closeDetails,
  createEvent,
  createOrg,
  inThreeDays,
  newEmail,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
  undoCheckIn,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { choose, menuOf } from './menu'
import { gotoHydrated, reloadHydrated } from './session'
import { screenshots } from './shots'

/** A Published Event in 3 days that, with `asks`, asks for company (required) and diet. */
async function summit(owner: ApiPerson, org: ApiOrg, { asks = true, namedTickets = true } = {}) {
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    namedTickets,
    ...inThreeDays(),
  })
  const company = asks ? await addPresetQuestion(owner, org, slug, 'company') : null
  if (asks) await addPresetQuestion(owner, org, slug, 'dietary')
  await publishEvent(owner, org, slug)
  return { slug, answers: company ? [{ questionId: company.id, text: 'Acme' }] : [] }
}

/** Ada buys her own ticket and one for Grace, whose name she misspells. */
async function adasOrder(request: APIRequestContext, { slug, answers }: Summit) {
  const buyer = await signedInPerson(request, 'Ada King')
  const guest = newEmail()
  const attendees = [
    { name: 'Ada King', email: buyer.email },
    { name: 'Grase Hoper', email: guest },
  ]
  await register(buyer, slug, attendees, answers)
  return { buyer, guest }
}

type Summit = Awaited<ReturnType<typeof summit>>

const attendees = (org: ApiOrg, slug: string) => `/orgs/${org.slug}/events/${slug}/attendees`
const answersOf = (page: Page, name: string) =>
  page.getByRole('button', { name: `Answers from ${name}` })

test('an owner corrects a name and answers after details closed, and the Buyer sees it', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const event = await summit(owner, org)
  const { buyer, guest } = await adasOrder(request, event)
  await closeDetails(owner, org, event.slug, 7)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  await gotoHydrated(page, attendees(org, event.slug))

  await answersOf(page, 'Grase Hoper').click()
  await expect(dialog.getByRole('definition')).toHaveText(['Acme', 'No answer'])
  await shot('read')
  await dialog.getByRole('button', { name: 'Edit details' }).click()
  await expect(dialog.getByLabel('Name')).toBeFocused()
  await expect(dialog.getByRole('definition').filter({ hasText: guest })).toBeVisible()
  await expect(dialog.getByLabel('Email')).toHaveCount(0)
  await shot('form')
  await dialog.getByLabel('Name').fill(' ')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByLabel('Name')).toHaveAccessibleDescription(
    'Enter a name of up to 100 characters.',
  )
  await dialog.getByLabel('Name').fill('Grace Hopper')
  await expect(dialog.getByLabel('Company')).not.toHaveAttribute('required')
  await dialog.getByLabel('Company').fill('')
  await dialog.getByLabel('Vegan').check()
  await shot('corrected')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('row', { name: /Grace Hopper/ })).toContainText(guest)
  await expect(answersOf(page, 'Grace Hopper')).toBeFocused()
  await shot('saved')

  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('definition')).toHaveText(['No answer', 'Vegan'])
  await shot('saved-answers')

  await signInPage(page, 'Ada King', buyer.email)
  await gotoHydrated(page, `/my-tickets?event=${event.slug}`)
  const ticket = page.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await expect(ticket.getByRole('button', { name: /Show QR code/ })).toBeVisible()
  await expect(ticket.getByRole('definition').filter({ hasText: 'Vegan' })).toBeVisible()
  await ticket.scrollIntoViewIfNeeded()
  await shot('my-tickets')
})

test('an owner on a phone corrects a searched name on an Event without questions', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const event = await summit(owner, org, { asks: false })
  await adasOrder(request, event)
  const shot = screenshots(page)
  const search = page.getByLabel('Find an attendee or buyer')
  const dialog = page.getByRole('dialog')
  await gotoHydrated(page, attendees(org, event.slug))
  await search.fill('Grase')
  await expect(page.locator('tbody tr')).toHaveCount(1)

  await choose(page, 'Grase Hoper', 'Edit details')
  await expect(dialog.getByLabel('Name')).toHaveValue('Grase Hoper')
  await fitsViewport(page)
  await shot('name-only')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(menuOf(page, 'Grase Hoper')).toBeFocused()

  await choose(page, 'Grase Hoper', 'Edit details')
  await dialog.getByLabel('Name').fill('Grace Hopper')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Nobody matches “Grase”.')).toBeVisible()
  await expect(search).toBeFocused()
})

test('an owner keeps what they typed when the ticket leaves the list, and loads its latest details', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const event = await summit(owner, org)
  const { guest } = await adasOrder(request, event)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const company = dialog.getByLabel('Company')
  const save = dialog.getByRole('button', { name: 'Save' })
  await gotoHydrated(page, attendees(org, event.slug))
  await page.getByLabel('Attendance').selectOption('Not checked in')
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await answersOf(page, 'Grase Hoper').click()
  await dialog.getByRole('button', { name: 'Edit details' }).click()
  await company.fill('Globex')

  await checkIn(guest)
  await expect(page.locator('tbody tr')).toHaveCount(1, { timeout: 10_000 })
  await expect(company).toHaveValue('Globex')
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('This ticket has been checked in')
  await shot('checked-in-meanwhile')

  await undoCheckIn(owner, org, event.slug, guest)
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('This ticket changed since you opened it.')
  await expect(company).toHaveValue('Globex')
  await shot('changed-meanwhile')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(company).toHaveValue('Acme')
  await company.fill('Initech')
  await save.click()
  await expect(dialog).toBeHidden()

  await checkIn(guest)
  await page.getByLabel('Attendance').selectOption('Checked in')
  await answersOf(page, 'Grase Hoper').click()
  await expect(dialog).toContainText("Checked in, so these details can't be changed")
  await expect(dialog.getByRole('definition')).toHaveText(['Initech', 'No answer'])
  await expect(dialog.getByRole('button', { name: 'Edit details' })).toHaveCount(0)
  await shot('locked')

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByLabel('Attendance').selectOption('All')
  await page.getByRole('button', { name: "Undo Grase Hoper's check-in" }).click()
  await choose(page, 'Grase Hoper', 'Edit details')
  await dialog.getByLabel('Name').fill('Grace Hopper')
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('row', { name: /Grace Hopper/ })).toBeVisible()
})

test('an owner changes only the answers of an unnamed ticket, and nothing on a cancelled one', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const { slug, answers } = await summit(owner, org, { namedTickets: false })
  const buyer = await signedInPerson(request, 'Ada King')
  await register(buyer, slug, 2, answers)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  await gotoHydrated(page, attendees(org, slug))

  await answersOf(page, 'Unassigned').click()
  await dialog.getByRole('button', { name: 'Edit details' }).click()
  await expect(dialog.getByLabel('Company')).toBeFocused()
  await expect(dialog.getByLabel('Name')).toHaveCount(0)
  await shot('unnamed')
  await dialog.getByLabel('Company').fill('Globex')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  await cancelTicket(buyer, slug)
  await reloadHydrated(page)
  await expect(page.getByRole('row', { name: /Ada King.*Cancelled/ })).toBeVisible()
  await answersOf(page, 'Ada King').click()
  await expect(dialog.getByText('Ticket cancelled')).toBeVisible()
  await expect(dialog.getByRole('definition')).toHaveText(['Acme', 'No answer'])
  await expect(dialog.getByRole('button', { name: 'Edit details' })).toHaveCount(0)
  await shot('cancelled')
})

test('staff read a ticket without any way to change it', async ({ page, request }) => {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const event = await summit(owner, org)
  await addMember(owner, org, staff, 'staff')
  await adasOrder(request, event)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  await gotoHydrated(page, attendees(org, event.slug))
  await expect(menuOf(page, 'Grase Hoper')).toHaveCount(0)
  await answersOf(page, 'Grase Hoper').click()
  await expect(dialog.getByRole('definition')).toHaveText(['Acme', 'No answer'])
  await expect(dialog.getByRole('button')).toHaveText(['Close'])
  await shot('staff')
})
