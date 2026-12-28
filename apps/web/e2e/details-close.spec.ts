import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addMember,
  addPresetQuestion,
  addTicketType,
  closeDetails,
  createEvent,
  createOrg,
  editEvent,
  endEvent,
  inThreeDays,
  newEmail,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { chooseTickets, panel } from './buying'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated, reloadHydrated } from './session'
import { screenshots } from './shots'

const days = (page: Page) => page.getByLabel('Close details this many days before the Event starts')
const setting = (page: Page) => page.getByRole('heading', { name: 'When details close' })

test('an owner closes details some days before the Event, then clears it', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    startsAt: '2099-03-15T09:00',
    endsAt: '2099-03-15T17:00',
  })
  const shot = screenshots(page)
  const save = page.getByRole('button', { name: 'Save', exact: true })
  const url = `/orgs/${org.slug}/events/${slug}/questions`
  await gotoHydrated(page, url)
  await expect(page.getByText('No questions yet.')).toBeVisible()
  await expect(setting(page)).toHaveCount(0)
  await shot('no-questions')

  await page.getByRole('button', { name: 'Dietary needs' }).click()
  await expect(setting(page)).toBeVisible()
  await expect(days(page)).toHaveAccessibleDescription('Closes when the Event ends.')
  await days(page).fill('7e')
  await save.click()
  await expect(days(page)).toHaveAccessibleDescription(/^Enter a whole number from 1 to 90/)
  await shot('refused')

  await days(page).fill('7')
  await expect(days(page)).toHaveAccessibleDescription('Closes Sunday 8 March, end of day.')
  await save.click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await reloadHydrated(page)
  await expect(days(page)).toHaveValue('7')
  await expect(days(page)).toHaveAccessibleDescription('Closes Sunday 8 March, end of day.')
  await shot('closing-day')

  await editEvent(owner, org, slug, {
    title: 'Tech Summit',
    startsAt: '2099-03-17T09:00',
    endsAt: '2099-03-17T17:00',
  })
  await days(page).fill('3')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('This Event changed since you opened it.')
  await shot('changed-meanwhile')
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(days(page)).toHaveAccessibleDescription('Closes Tuesday 10 March, end of day.')
  await days(page).fill('')
  await save.click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await reloadHydrated(page)
  await expect(days(page)).toHaveValue('')
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await days(page).scrollIntoViewIfNeeded()
  await shot('cleared-on-a-phone')
})

test('an owner sees that a closing day in the past closes details at once', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const times = inThreeDays()
  const slug = await createEvent(owner, org, { title: 'Tech Summit', namedTickets: true, ...times })
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await days(page).fill('7')
  await expect(days(page)).toHaveAccessibleDescription(
    /has passed, so details close as soon as you save\.$/,
  )
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await save.scrollIntoViewIfNeeded()
  await shot('before-saving')
  await save.click()
  await expect(days(page)).toHaveAccessibleDescription(/^Closed .*, end of day\.$/)
  await shot('closed-at-once')
})

test('staff see when details close without any way to change it', async ({ page, request }) => {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, staff, 'staff')
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPresetQuestion(owner, org, slug, 'company')
  await closeDetails(owner, org, slug, 7)
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/questions`)
  await expect(page.getByText('Closes Wednesday 13 May, end of day.')).toBeVisible()
  await expect(days(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  await shot('staff')
})

/** A Published Tech Summit in 3 days, with a second Ticket Type, whose company and diet are both optional. */
async function summit(request: APIRequestContext, { namedTickets = false } = {}) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    namedTickets,
    ...inThreeDays(),
  })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
  const company = await addPresetQuestion(owner, org, slug, 'company')
  await owner.rpc('event/updateQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    questionId: company.id,
    version: 0,
    question: { label: 'Company', type: 'short_text', required: false },
  })
  const dietary = await addPresetQuestion(owner, org, slug, 'dietary')
  await publishEvent(owner, org, slug)
  return { owner, org, slug, dietary }
}

const button = (page: Page, name: string | RegExp) => panel(page).getByRole('button', { name })
const diet = (page: Page) => panel(page).getByRole('group', { name: 'Dietary needs (optional)' })
const company = (page: Page) => panel(page).getByLabel('Company (optional)')

test('a Buyer of two tickets sees until when details can change, then every question once closed', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  const next = button(page, 'Continue · Free')
  const final = panel(page).getByText(
    "Details are already closed for this Event, so what you fill in here can't be changed afterwards.",
  )
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 1)
  await chooseTickets(page, 'VIP', 1)
  await next.click()
  await expect(panel(page).getByText('Details can be changed until the Event ends.')).toBeVisible()
  await expect(diet(page)).toBeVisible()
  await expect(button(page, /Ready|to fill in/)).toHaveCount(0)

  await closeDetails(owner, org, slug, 1)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 1)
  await chooseTickets(page, 'VIP', 1)
  await next.click()
  await expect(
    panel(page).getByText(/Details can be changed until the end of \w+day /),
  ).toBeVisible()
  await panel(page).scrollIntoViewIfNeeded()
  await shot('still-open')

  await closeDetails(owner, org, slug, 7)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 0)
  await chooseTickets(page, 'VIP', 1)
  await next.click()
  await panel(page).getByLabel('Vegan').check()
  await button(page, 'Back').click()
  await chooseTickets(page, 'General admission', 1)
  await next.click()
  await expect(final).toBeVisible()
  await expect(button(page, /^Your ticket General admission.*Ready$/)).toBeVisible()
  await expect(panel(page).getByLabel('Vegan')).toBeChecked()
  await company(page).fill('Acme')
  await button(page, 'Use this company for all tickets').click()
  await panel(page).scrollIntoViewIfNeeded()
  await shot('closed-own-ticket')
  await button(page, 'Next ticket').click()
  await expect(company(page)).toHaveValue('Acme')
  // The Buyer's own diet, typed when this ticket was theirs, isn't their colleague's.
  await expect(diet(page)).toBeVisible()
  await expect(panel(page).getByLabel('Vegan')).not.toBeChecked()
  await shot('closed-other-ticket')
  await button(page, /^Register$/).click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
})

test('a Buyer reads the details in My tickets once they close', async ({ page, request }) => {
  const { owner, org, slug, dietary } = await summit(request, { namedTickets: true })
  const buyer = await signInPage(page, 'Ada King')
  const tickets = page.getByRole('region', { name: 'Tickets' })
  const guestEmail = newEmail()
  const guest = tickets.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  const edits = tickets.getByRole('button', { name: /^Edit the details/ })
  const shot = screenshots(page)
  const [, vegetarian, vegan] = dietary.choices
  await register(
    buyer,
    slug,
    [
      { name: 'Ada King', email: buyer.email },
      { name: 'Grace Hopper', email: guestEmail },
    ],
    [{ questionId: dietary.id, choiceIds: [vegetarian?.id ?? '', vegan?.id ?? ''] }],
  )
  await closeDetails(owner, org, slug, 1)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(tickets.getByRole('button', { name: /Show QR code/ })).toHaveCount(2)
  await expect(tickets.getByText(/^Details can be changed until the end of \w+day /)).toBeVisible()
  await expect(guest).toContainText('You can still add: Company')
  await expect(edits).toHaveCount(2)
  await guest.scrollIntoViewIfNeeded()
  await shot('still-open')

  await closeDetails(owner, org, slug, 7)
  await reloadHydrated(page)
  await expect(tickets.getByRole('button', { name: /Show QR code/ })).toHaveCount(2)
  await expect(
    tickets.getByText(/^Details closed at the end of \w+day .*, so they can't be changed\.$/),
  ).toBeVisible()
  await expect(edits).toHaveCount(0)
  await expect(tickets).not.toContainText('You can still add')
  for (const [label, value] of [
    ['Name', 'Grace Hopper'],
    ['Email', guestEmail],
    ['Company', 'No answer'],
    ['Dietary needs', 'Vegetarian, Vegan'],
  ] as const) {
    await expect(guest.getByRole('term').filter({ hasText: label })).toBeVisible()
    await expect(guest.getByRole('definition').filter({ hasText: value })).toBeVisible()
  }
  await expect(guest.getByRole('button', { name: /^Cancel this/ })).toBeVisible()
  await guest.scrollIntoViewIfNeeded()
  await shot('closed')
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await guest.scrollIntoViewIfNeeded()
  await shot('closed-on-a-phone')

  await closeDetails(owner, org, slug, null)
  await endEvent(slug)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(
    page.getByText("Details closed when the Event ended, so they can't be changed."),
  ).toBeVisible()
})

test('a Buyer of only their own ticket is told of a closing only once it is final', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    namedTickets: true,
    ...inThreeDays(),
  })
  await publishEvent(owner, org, slug)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  const next = button(page, 'Continue · Free')
  await gotoHydrated(page, `/events/${slug}`)
  await next.click()
  await expect(panel(page).getByLabel('Name')).toHaveValue('Ada King')
  await expect(panel(page).getByText(/Details can be changed/)).toHaveCount(0)

  await closeDetails(owner, org, slug, 7)
  await gotoHydrated(page, `/events/${slug}`)
  await next.click()
  await expect(panel(page).getByText(/^Details are already closed for this Event/)).toBeVisible()
  await button(page, /^Register$/).click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  const ticket = page.getByRole('listitem').filter({ hasText: 'Your ticket' })
  await expect(ticket.getByRole('button', { name: /Show QR code/ })).toBeVisible()
  await expect(ticket.getByRole('definition').filter({ hasText: 'Ada King' })).toBeVisible()
  await expect(page.getByText(/^Details closed at the end of/)).toBeVisible()
  await ticket.scrollIntoViewIfNeeded()
  await shot('own-ticket')
})
