import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  type ApiOrg,
  type ApiPerson,
  addMember,
  addSession,
  checkIn,
  closeDetails,
  createEvent,
  createOrg,
  moveToDay,
  newEmail,
  publishEvent,
  register,
  showAgenda,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const threeDays = { startsAt: '2099-05-20T09:00', endsAt: '2099-05-22T17:00' }

const at = (startsAt: string, endsAt: string) => ({ day: 1, startsAt, endsAt })

/** A Published three-day Event that shows an agenda with two workshops at the same time. */
async function craftDays(owner: ApiPerson, namedTickets = false) {
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Product Craft Days',
    ...threeDays,
    namedTickets,
  })
  await publishEvent(owner, org, slug)
  const pricing = await addSession(owner, org, slug, {
    ...at('10:45', '12:45'),
    title: 'Pricing your first product',
    room: 'Studio 1',
    places: 4,
  })
  const interviews = await addSession(owner, org, slug, {
    ...at('10:45', '12:45'),
    title: 'Interviews that change your roadmap',
    room: 'Studio 2',
  })
  await showAgenda(owner, org, slug)
  return { org, slug, pricing, interviews }
}

type Ticket = { id: string; own: boolean; edit: { version: number } | null }

/** `person` gives their own ticket places in exactly `sessions`. */
async function choose(person: ApiPerson, slug: string, sessions: { id: string }[]) {
  const code = shortCodeOf(slug)
  const { tickets } = await person.rpc<{ tickets: Ticket[] }>('event/getTickets', { code })
  const registrationId = tickets.find(({ own }) => own)?.id
  const { version } = await person.rpc<{ version: number }>('event/sessionChoices', {
    code,
    registrationId,
  })
  const sessionIds = sessions.map(({ id }) => id)
  await person.rpc('event/changeSessions', { code, registrationId, version, sessionIds })
}

const dialogOf = (page: Page) => page.getByRole('dialog')
/** After its end time, so that another's "Same time as" doesn't match. */
const starting = (title: string) => new RegExp(`[AP]M ${title}`)
const row = (page: Page, title: string) =>
  dialogOf(page)
    .getByRole('listitem')
    .filter({ hasText: starting(title) })
const tick = (page: Page, title: string) =>
  dialogOf(page).getByRole('checkbox', { name: starting(title) })
const save = (page: Page) => dialogOf(page).getByRole('button', { name: 'Save Sessions' })
const onTicket = (page: Page) =>
  page.getByRole('region', { name: 'Tickets' }).getByRole('group').getByRole('listitem')

test('a holder chooses between Sessions at the same time, then swaps one', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug } = await craftDays(owner)
  await addSession(owner, org, slug, {
    ...at('13:00', '14:00'),
    title: 'Lunch',
    room: 'Foyer',
    entry: 'open',
  })
  const design = { ...at('14:00', '16:00'), title: 'Prototyping without a designer' }
  const full = await addSession(owner, org, slug, { ...design, room: 'Lab', places: 1 })
  await register(owner, slug)
  await choose(owner, slug, [full])
  await addSession(owner, org, slug, {
    ...at('10:00', '12:00'),
    day: 3,
    title: 'From side project to company',
    room: 'Studio 1',
  })
  const ada = await signInPage(page, 'Ada King')
  await register(ada, slug)
  await choose(ada, slug, [])
  const shot = screenshots(page)
  const dialog = dialogOf(page)
  const opens = page.getByRole('button', { name: /^(Choose|Change) Sessions: General admission/ })

  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(page.getByText('No Sessions chosen yet')).toBeVisible()
  await expect(opens).toHaveText('Choose')
  await opens.scrollIntoViewIfNeeded()
  await shot('none-chosen')

  await opens.click()
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText([
    'Day 1 · Wednesday 20 May',
    'Day 3 · Friday 22 May',
  ])
  await expect(row(page, 'Pricing')).toHaveText(
    /^10:45.AM – 12:45.PM Pricing your first product Studio 1 · 4 places left\s*$/,
  )
  await expect(row(page, 'Interviews')).toHaveText(/Studio 2\s*$/)
  await expect(row(page, 'Lunch')).toContainText('Included')
  await expect(row(page, 'Prototyping')).toContainText('Full')
  await expect(dialog.getByRole('checkbox')).toHaveCount(3)
  await shot('choices')

  await tick(page, 'Pricing').click()
  await expect(row(page, 'Interviews')).toContainText('Same time as Pricing your first product')
  await tick(page, 'From side project').click()
  await expect(tick(page, 'Interviews')).toBeEnabled()
  await shot('same-time')
  await save(page).click()
  await expect(dialog).toHaveCount(0)
  await expect(opens).toBeFocused()
  await expect(opens).toHaveText('Change')
  await expect(onTicket(page)).toHaveText([/Pricing/, /From side project/])
  await shot('on-the-ticket')

  await opens.click()
  await expect(tick(page, 'Pricing')).toBeChecked()
  await tick(page, 'Pricing').click()
  await tick(page, 'Interviews').click()
  await shot('swapping')
  await save(page).click()
  await expect(dialog).toHaveCount(0)
  await expect(onTicket(page)).toHaveText([/Interviews/, /From side project/])
  await shot('swapped')

  await opens.click()
  await page.setViewportSize({ width: 390, height: 700 })
  await fitsViewport(page)
  await expect(save(page)).toBeInViewport({ ratio: 1 })
  await shot('phone')
  await row(page, 'From side project').scrollIntoViewIfNeeded()
  await expect(save(page)).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('a holder whose Session filled up keeps their choices, and one changed elsewhere reloads', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug, interviews } = await craftDays(owner)
  const audit = { ...at('14:00', '16:00'), title: 'Accessibility audit' }
  const last = await addSession(owner, org, slug, { ...audit, room: 'Lab', places: 1 })
  await register(owner, slug)
  await choose(owner, slug, [])
  const ada = await signInPage(page, 'Ada King')
  await register(ada, slug)
  await choose(ada, slug, [])
  const shot = screenshots(page)
  const dialog = dialogOf(page)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await page.getByRole('button', { name: /^Choose Sessions/ }).click()
  await expect(row(page, 'Accessibility audit')).toContainText('1 place left')
  await tick(page, 'Accessibility audit').click()
  await tick(page, 'Interviews').click()

  await choose(owner, slug, [last])
  await save(page).click()

  await expect(
    dialog.getByText('Accessibility audit is full now. Choose another, or leave it out.'),
  ).toBeInViewport({ ratio: 1 })
  await expect(tick(page, 'Accessibility audit')).toBeChecked()
  await expect(tick(page, 'Interviews')).toBeChecked()
  await expect(row(page, 'Accessibility audit')).toContainText('Full')
  await shot('filled-up')
  await tick(page, 'Accessibility audit').click()
  await expect(tick(page, 'Accessibility audit')).toHaveCount(0)

  await choose(ada, slug, [interviews])
  await save(page).click()
  await expect(dialog.getByText('This ticket changed since you opened it.')).toBeVisible()
  await shot('changed-elsewhere')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(tick(page, 'Interviews')).toBeChecked()
  await tick(page, 'Pricing').click()
  await save(page).click()
  await expect(dialog).toHaveCount(0)
  await expect(onTicket(page)).toHaveText([/Interviews/, /Pricing/])
})

test('a Session that has started stays on the ticket, and one missed cannot be chosen', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug, pricing } = await craftDays(owner)
  await addSession(owner, org, slug, { ...at('10:00', '11:00'), day: 3, title: 'Closing talk' })
  const ada = await signInPage(page, 'Ada King')
  await register(ada, slug)
  await choose(ada, slug, [pricing])
  await moveToDay(slug, 2)
  const shot = screenshots(page)

  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await page.getByRole('button', { name: /^Change Sessions/ }).click()

  await expect(tick(page, 'Pricing')).toBeChecked()
  await expect(tick(page, 'Pricing')).toBeDisabled()
  await expect(row(page, 'Interviews')).toContainText('Already started')
  await expect(row(page, 'Interviews').getByRole('checkbox')).toHaveCount(0)
  await expect(tick(page, 'Closing talk')).toBeEnabled()
  await shot('started')
})

test('a holder who gives up a Session as it starts keeps it, and saves the rest', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug, pricing } = await craftDays(owner)
  await addSession(owner, org, slug, { ...at('10:00', '11:00'), day: 3, title: 'Closing talk' })
  const ada = await signInPage(page, 'Ada King')
  await register(ada, slug)
  await choose(ada, slug, [pricing])
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await page.getByRole('button', { name: /^Change Sessions/ }).click()
  await tick(page, 'Pricing').click()
  await tick(page, 'Closing talk').click()
  await moveToDay(slug, 2)

  await save(page).click()

  await expect(
    dialogOf(page).getByText(
      "Pricing your first product has started, so it can't be changed any more.",
    ),
  ).toBeVisible()
  await expect(tick(page, 'Pricing')).toBeChecked()
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await save(page).click()
  await expect(dialogOf(page)).toHaveCount(0)
  await expect(onTicket(page)).toHaveText([/Pricing/, /Closing talk/])
})

test('a Buyer changes the Sessions of a guest ticket until it is claimed, also once details closed and it is checked in', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug } = await craftDays(owner, true)
  // The Event starts the day after tomorrow, so its details closed days ago.
  await closeDetails(owner, org, slug, 7)
  await moveToDay(slug, -1)
  const buyer = await signInPage(page, 'Ada King')
  const lin = await signedInPerson(request, 'Lin Chen')
  const grace = { name: 'Grace Hopper', email: newEmail() }
  await register(buyer, slug, [
    { name: 'Ada King', email: buyer.email },
    grace,
    { name: 'Lin Chen', email: lin.email },
  ])
  // Opening their tickets claims it.
  await lin.rpc('event/getTickets', { code: shortCodeOf(slug) })
  await checkIn(grace.email)
  const shot = screenshots(page)
  const ticketOf = (name: string) =>
    page.getByRole('region', { name: 'Tickets' }).getByRole('listitem').filter({ hasText: name })

  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(ticketOf('Lin Chen').getByRole('button', { name: /Sessions/ })).toHaveCount(0)
  await ticketOf('Lin Chen').scrollIntoViewIfNeeded()
  await shot('guests')
  await ticketOf('Grace Hopper')
    .getByRole('button', { name: /^Choose Sessions/ })
    .click()
  await tick(page, 'Pricing').click()
  await save(page).click()
  await expect(dialogOf(page)).toHaveCount(0)
  await expect(ticketOf('Grace Hopper').getByRole('group')).toContainText('Pricing')
  await ticketOf('Lin Chen').scrollIntoViewIfNeeded()
  await shot('guest-changed')
})

/** The attendee list of an Event where Ada's checked-in ticket has one Session. */
async function adasTicket(request: APIRequestContext) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const event = await craftDays(owner)
  // A request holds one session, so the owner's is replaced from here on.
  return { owner, ...event, url: attendeesUrl(event.org, event.slug) }
}

const attendeesUrl = (org: ApiOrg, slug: string) => `/orgs/${org.slug}/events/${slug}/attendees`

for (const role of ['admin', 'staff'] as const) {
  test(`${role === 'admin' ? 'an admin changes' : 'staff read'} the Sessions of a checked-in ticket from the attendee list`, async ({
    page,
    request,
  }) => {
    const { owner, org, slug, pricing, url } = await adasTicket(request)
    await addMember(owner, org, await signInPage(page, 'Mel Member'), role)
    const ada = await signedInPerson(request, 'Ada King')
    await register(ada, slug)
    await choose(ada, slug, [pricing])
    await checkIn(ada.email)
    const shot = screenshots(page)
    const sessions = page.getByRole('button', { name: 'Sessions of Ada King' })

    await gotoHydrated(page, url)
    await sessions.click()
    await expect(tick(page, 'Pricing')).toBeChecked()
    if (role === 'staff') {
      await expect(tick(page, 'Pricing')).toBeDisabled()
      await expect(tick(page, 'Interviews')).toBeDisabled()
      await expect(save(page)).toHaveCount(0)
      await shot('read-only')
      return
    }
    await tick(page, 'Pricing').click()
    await tick(page, 'Interviews').click()
    await shot('changing')
    await save(page).click()
    await expect(dialogOf(page)).toHaveCount(0)
    await expect(sessions).toBeFocused()
    await shot('saved')
    await sessions.click()
    await expect(tick(page, 'Interviews')).toBeChecked()
    await expect(tick(page, 'Pricing')).not.toBeChecked()
  })
}
