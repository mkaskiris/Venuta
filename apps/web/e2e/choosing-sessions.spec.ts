import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addSession,
  addTicketType,
  chooseSessions,
  createEvent,
  createOrg,
  editSession,
  limitToSessions,
  moveToDay,
  newEmail,
  password,
  personWithPassword,
  publishEvent,
  register,
  showAgenda,
  signedInPerson,
  signInPage,
} from './arrange'
import { chooseTickets, panel, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated, refocus, setOwnClientIp } from './session'
import { screenshots } from './shots'
import { inStack } from './stack'

const phone = { width: 390, height: 844 }
const craftDays = { startsAt: '2099-05-20T09:00', endsAt: '2099-05-22T17:00' }
const thursday = '2099-05-21'

/**
 * A Published three-day Event with a Thursday ticket. On Thursday two workshops run at the same
 * time, "Pricing" with `places`, before lunch for everyone and a closing talk.
 */
async function craftDaysEvent(
  request: APIRequestContext,
  { places = 3, ...event }: { places?: number; namedTickets?: boolean } = {},
) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Product Craft Days',
    ...craftDays,
    ...event,
  })
  await addTicketType(owner, org, slug, {
    name: 'Thursday',
    priceCents: 0,
    vatRateBp: 0,
    admits: { kind: 'days', days: [thursday] },
  })
  await publishEvent(owner, org, slug)
  const add = (title: string, startsAt: string, endsAt: string, change = {}) =>
    addSession(owner, org, slug, { title, day: 2, startsAt, endsAt, ...change })
  const pricing = await add('Pricing your first product', '10:45', '12:45', {
    room: 'Studio 1',
    places,
  })
  const interviews = await add('Interviews that change your roadmap', '10:45', '12:45', {
    room: 'Studio 2',
  })
  await add('Lunch', '13:00', '14:00', { room: 'Foyer', entry: 'open' })
  const closing = await add('Closing talk', '16:00', '17:00', { room: 'Main hall' })
  return { owner, org, slug, pricing, interviews, closing }
}

/** After its end time, so that another's "same time as" doesn't match. */
const starting = (title: string) => new RegExp(`[AP]M ${title}`)
const row = (page: Page, title: string) =>
  panel(page)
    .getByRole('listitem')
    .filter({ hasText: starting(title) })
const tick = (page: Page, title: string) =>
  panel(page).getByRole('checkbox', { name: starting(title) })
const button = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true })
const heading = (page: Page, name: string) => panel(page).getByRole('heading', { name })
const onTicket = (page: Page) =>
  page.getByRole('region', { name: 'Tickets' }).getByRole('group').getByRole('listitem')

/** Takes one of the places in `session`, on a new Person's whole-Event ticket. */
async function takePlace(request: APIRequestContext, slug: string, session: { id: string }) {
  const person = await signedInPerson(request, 'Someone Else')
  await register(person, slug, [{ name: 'Someone Else', email: person.email }])
  await chooseSessions(person, slug, [session])
}

test('a person buys a day ticket, chooses between two Sessions at the same time and finds theirs in My tickets', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await craftDaysEvent(request)
  await showAgenda(owner, org, slug)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Thursday', 1)
  await shot('tickets')
  await button(page, 'Continue · Free').click()

  await expect(heading(page, 'Choose Sessions')).toBeFocused()
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await expect(tick(page, 'Pricing')).not.toBeChecked()
  await expect(row(page, 'Pricing')).toContainText('Studio 1 · 3 places left')
  await expect(row(page, 'Pricing')).toContainText(
    'Choose one: same time as Interviews that change your roadmap',
  )
  await expect(row(page, 'Interviews')).toContainText(
    'Choose one: same time as Pricing your first product',
  )
  await expect(row(page, 'Interviews')).not.toContainText('left')
  await expect(row(page, 'Lunch')).toContainText('Included')
  await expect(page.locator('main [data-position="0"]').first()).toContainText('Thursday')
  await expect(button(page, 'Register')).toBeEnabled()
  await shot('choose')

  await tick(page, 'Pricing').click()
  await expect(row(page, 'Pricing')).not.toContainText('ame time as')
  await expect(row(page, 'Interviews')).toContainText('Same time as Pricing your first product')
  await tick(page, 'Closing talk').click()
  await shot('chosen')

  await button(page, 'Back').click()
  await expect(heading(page, 'Tickets')).toBeFocused()
  await button(page, 'Continue · Free').click()
  await expect(tick(page, 'Pricing')).toBeChecked()
  await expect(tick(page, 'Closing talk')).not.toBeChecked()

  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(onTicket(page)).toHaveText([/Pricing your first product/])
  await onTicket(page).first().scrollIntoViewIfNeeded()
  await shot('my-tickets')
})

test('a signed-out Buyer chooses for two tickets on a phone, and keeps the choices through signing in and going back', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await craftDaysEvent(request, { namedTickets: true })
  await showAgenda(owner, org, slug)
  const ada = await personWithPassword(request, 'Ada King')
  await setOwnClientIp(page)
  await page.setViewportSize(phone)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Get ticket' }).click()
  await chooseTickets(panel(page), 'General admission', 1)
  await chooseTickets(panel(page), 'Thursday', 1)
  await button(page, 'Continue · Free').click()

  await expect(heading(page, 'Choose Sessions')).toBeFocused()
  await expect(button(page, 'Ticket 1')).toHaveAttribute('aria-pressed', 'true')
  await expect(panel(page)).toContainText('General admission · We picked')
  await tick(page, 'Pricing').click()
  await fitsViewport(page)
  await shot('ticket-1')

  await button(page, 'Next: ticket 2').click()
  await expect(heading(page, 'Choose Sessions')).toBeFocused()
  await expect(panel(page)).toContainText('Thursday · We picked')
  await expect(row(page, 'Pricing')).toContainText('2 places left')
  await expect(tick(page, 'Pricing')).not.toBeChecked()
  await shot('ticket-2')
  await button(page, 'Same as ticket 1').click()
  await expect(tick(page, 'Pricing')).toBeChecked()
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await expect(button(page, 'Same as ticket 1')).toHaveCount(0)
  await tick(page, 'Closing talk').click()
  await shot('same-as-ticket-1')

  await button(page, 'Back').click()
  await expect(button(page, 'Ticket 1')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Ticket 2').click()
  await button(page, 'Continue · Free').click()
  await expect(heading(page, 'How do you want to continue?')).toBeFocused()
  await button(page, 'Sign in').click()
  await panel(page).getByLabel('Email').fill(ada.email)
  await panel(page).getByLabel('Password').fill(password)
  await button(page, 'Sign in').click()

  await expect(heading(page, "Who's coming?")).toBeFocused()
  await button(page, 'Back').click()
  await expect(button(page, 'Ticket 2')).toHaveAttribute('aria-pressed', 'true')
  await expect(tick(page, 'Pricing')).toBeChecked()
  await expect(tick(page, 'Closing talk')).not.toBeChecked()
  await tick(page, 'Closing talk').scrollIntoViewIfNeeded()
  await shot('kept')
  await button(page, 'Continue · Free').click()
  await button(page, 'Next ticket').click()
  await panel(page).getByLabel('Name').fill('Grace Hopper')
  await panel(page).getByLabel('Email').fill(newEmail())
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()

  const { tickets } = await ada.rpc<{ tickets: { sessions: { title: string }[] }[] }>(
    'event/getTickets',
    { code: shortCodeOf(slug) },
  )
  expect(tickets.map(({ sessions }) => sessions.map(({ title }) => title)).sort()).toEqual([
    ['Pricing your first product'],
    ['Pricing your first product', 'Closing talk'],
  ])
})

test('a Session that filled up is refused by name, and the Buyer picks another', async ({
  page,
  request,
}) => {
  const { owner, org, slug, pricing } = await craftDaysEvent(request, {
    places: 1,
    namedTickets: true,
  })
  await showAgenda(owner, org, slug)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'General admission', 1)
  await button(page, 'Continue · Free').click()
  await tick(page, 'Pricing').click()
  await button(page, 'Continue · Free').click()
  await expect(heading(page, "Who's coming?")).toBeFocused()
  await takePlace(request, slug, pricing)
  await button(page, 'Register').click()

  await expect(heading(page, 'Choose Sessions')).toBeFocused()
  await expect(panel(page).getByRole('alert')).toContainText('Pricing your first product is full')
  await expect(row(page, 'Pricing')).toContainText('Full')
  await expect(tick(page, 'Pricing')).toBeChecked()
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await tick(page, 'Closing talk').scrollIntoViewIfNeeded()
  await expect(panel(page).getByRole('alert')).toBeInViewport({ ratio: 1 })
  await shot('full')

  await tick(page, 'Pricing').click()
  await expect(panel(page).getByRole('alert')).toHaveCount(0)
  await expect(tick(page, 'Pricing')).toHaveCount(0)
  await tick(page, 'Interviews').click()
  await shot('another')
  await button(page, 'Continue · Free').click()
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('a Session that moved on a ticket the Buyer isn’t looking at refuses the Order', async ({
  page,
  request,
}) => {
  const { owner, org, slug, pricing, closing } = await craftDaysEvent(request)
  await showAgenda(owner, org, slug)
  await page.clock.install()
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Thursday', 3)
  await button(page, 'Continue · Free').click()
  await tick(page, 'Pricing').click()
  await tick(page, 'Closing talk').click()
  await button(page, 'Next: ticket 2').click()
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await button(page, 'Next: ticket 3').click()
  await tick(page, 'Closing talk').click()

  // Off the ticket's day, so ticket 1 has nothing left of what was picked for it.
  await editSession(owner, org, slug, pricing, { day: 1 })
  await editSession(owner, org, slug, closing, { startsAt: '15:00', endsAt: '16:00' })
  await refocus(page, 'event/getPublished')
  await expect(row(page, 'Pricing')).toHaveCount(0)
  await button(page, 'Register').click()
  await expect(panel(page).getByRole('alert')).toContainText("can't be")
  await expect(button(page, 'Ticket 1')).toHaveAttribute('aria-pressed', 'true')
  await shot('gone')

  // Going back to the tickets and on again shows ticket 1 only.
  await button(page, 'Back').click()
  await button(page, 'Continue · Free').click()
  await button(page, 'Ticket 3').click()
  await button(page, 'Register').click()
  await expect(panel(page).getByRole('alert')).toContainText('Closing talk has moved')
  await expect(button(page, 'Ticket 2')).toHaveAttribute('aria-pressed', 'true')
  await expect(row(page, 'Closing talk')).toContainText('3:00')
  await shot('moved')
  await button(page, 'Next: ticket 3').click()
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('two tickets that lose their last Session at once are each refused only once', async ({
  page,
  request,
}) => {
  const { owner, org, slug, pricing, interviews, closing } = await craftDaysEvent(request)
  await showAgenda(owner, org, slug)
  await page.clock.install()
  await signInPage(page, 'Ada King')

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'General admission', 1)
  await chooseTickets(panel(page), 'Thursday', 2)
  await button(page, 'Continue · Free').click()
  await expect(panel(page)).toContainText('General admission · We picked')
  for (const session of [pricing, interviews, closing])
    await editSession(owner, org, slug, session, { day: 1 })
  await refocus(page, 'event/getPublished')

  for (const ticket of [2, 3]) {
    await button(page, 'Register').click()
    await expect(panel(page).getByRole('alert')).toContainText(`for ticket ${ticket} can't be`)
  }
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('an agenda hidden while the Buyer chooses doesn’t stop them from buying', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await craftDaysEvent(request, { namedTickets: true })
  await showAgenda(owner, org, slug)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'General admission', 1)
  await button(page, 'Continue · Free').click()
  await tick(page, 'Pricing').click()
  await button(page, 'Continue · Free').click()
  await showAgenda(owner, org, slug, false)
  await button(page, 'Register').click()

  await expect(heading(page, 'Tickets')).toBeFocused()
  await expect(panel(page).getByRole('alert')).toContainText('has just hidden the agenda')
  await expect(quantityOf(panel(page), 'General admission')).toHaveText('1')
  await shot('hidden')
  await button(page, 'Continue · Free').click()
  await expect(heading(page, "Who's coming?")).toBeFocused()
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('a ticket keeps the choices made for it when the one whose Sessions overlap is removed', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await craftDaysEvent(request)
  await addTicketType(owner, org, slug, {
    name: 'Wednesday',
    priceCents: 0,
    vatRateBp: 0,
    admits: { kind: 'days', days: ['2099-05-20'] },
  })
  const opening = { title: 'Opening talk', day: 1, startsAt: '10:00', endsAt: '11:00' }
  await addSession(owner, org, slug, opening)
  await showAgenda(owner, org, slug)
  const ada = await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Thursday', 1)
  await chooseTickets(panel(page), 'Wednesday', 1)
  await button(page, 'Continue · Free').click()
  await inStack(page, 'Thursday').press('ArrowRight')
  await expect(button(page, 'Ticket 2')).toHaveAttribute('aria-pressed', 'true')
  await expect(inStack(page, 'Wednesday')).toBeChecked()
  // Not in the Order, so there is nothing to choose for it.
  await inStack(page, 'Wednesday').press('ArrowRight')
  await expect(inStack(page, 'Wednesday')).toBeChecked()
  await tick(page, 'Opening talk').click()
  await button(page, 'Back').click()
  await button(page, 'Back').click()
  await chooseTickets(panel(page), 'Thursday', 0)
  await button(page, 'Continue · Free').click()

  await expect(tick(page, 'Opening talk')).not.toBeChecked()
  await shot('kept')
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
  const { tickets } = await ada.rpc<{ tickets: { sessions: unknown[] }[] }>('event/getTickets', {
    code: shortCodeOf(slug),
  })
  expect(tickets.map(({ sessions }) => sessions)).toEqual([[]])
})

test('a Session kept out of a day ticket shows it needs a separate one, while buying and in My tickets', async ({
  page,
  request,
}) => {
  const { owner, org, slug, pricing, interviews, closing } = await craftDaysEvent(request)
  const at = { day: 2, startsAt: '10:45', endsAt: '12:45' }
  await addSession(owner, org, slug, { title: 'Masterclass', ...at, room: 'Studio 3' })
  await limitToSessions(slug, 'Thursday', [pricing, interviews, closing])
  await showAgenda(owner, org, slug)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Thursday', 1)
  await button(page, 'Continue · Free').click()
  await expect(row(page, 'Masterclass')).toContainText('Separate ticket')
  await expect(tick(page, 'Masterclass')).toHaveCount(0)
  await tick(page, 'Pricing').click()
  await expect(row(page, 'Masterclass')).not.toContainText('ame time as')
  await expect(row(page, 'Interviews')).toContainText('Same time as Pricing your first product')
  await expect(row(page, 'Interviews')).not.toContainText('Masterclass')
  await shot('separate')

  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await page.getByRole('button', { name: /^Change Sessions/ }).click()
  const mine = page
    .getByRole('dialog')
    .getByRole('listitem')
    .filter({ hasText: starting('Masterclass') })
  await expect(mine).toContainText('Separate ticket')
  await expect(mine).not.toContainText('ame time as')
  await shot('separate-in-my-tickets')
})

test('a ticket limited to fewer Sessions since the page loaded is refused, and the Buyer sees which are left', async ({
  page,
  request,
}) => {
  const { owner, org, slug, closing } = await craftDaysEvent(request)
  await showAgenda(owner, org, slug)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Thursday', 1)
  await button(page, 'Continue · Free').click()
  await tick(page, 'Pricing').click()
  await limitToSessions(slug, 'Thursday', [closing])
  await button(page, 'Register').click()

  await expect(panel(page).getByRole('alert')).toContainText('Thursday covers fewer Sessions now')
  await shot('refused')
  await button(page, 'Continue · Free').click()
  await expect(row(page, 'Pricing')).toContainText('Separate ticket')
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await shot('new-list')
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(onTicket(page)).toHaveText([/Closing talk/])
})

test('a list set while the Buyer never had to choose shows them the Sessions before they buy', async ({
  page,
  request,
}) => {
  const { owner, org, slug, closing } = await craftDaysEvent(request)
  const late = await addSession(owner, org, slug, {
    title: 'Drinks',
    day: 2,
    startsAt: '18:00',
    endsAt: '19:00',
  })
  await limitToSessions(slug, 'Thursday', [closing, late])
  await showAgenda(owner, org, slug)
  await signInPage(page, 'Ada King')

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Thursday', 1)
  await limitToSessions(slug, 'Thursday', [closing])
  await button(page, 'Register').click()

  await expect(panel(page).getByRole('alert')).toContainText('Thursday covers fewer Sessions now')
  await chooseTickets(panel(page), 'Thursday', 2)
  await button(page, 'Continue · Free').click()
  await expect(row(page, 'Drinks')).toContainText('Separate ticket')
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await button(page, 'Next: ticket 2').click()
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('a ticket left with only a Session that has started still shows the Buyer what it lost', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await craftDaysEvent(request)
  const at = { startsAt: '09:00', endsAt: '10:00' }
  const opening = await addSession(owner, org, slug, { title: 'Opening', day: 1, ...at })
  const farewell = await addSession(owner, org, slug, { title: 'Farewell', day: 3, ...at })
  await limitToSessions(slug, 'General admission', [opening, farewell])
  await showAgenda(owner, org, slug)
  await moveToDay(slug, 2)
  await signInPage(page, 'Ada King')

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'General admission', 1)
  await limitToSessions(slug, 'General admission', [opening])
  await button(page, 'Register').click()

  await expect(panel(page).getByRole('alert')).toContainText('covers fewer Sessions now')
  await button(page, 'Continue · Free').click()
  await expect(row(page, 'Farewell')).toContainText('Separate ticket')
  await expect(row(page, 'Opening')).toContainText('Already started')
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('nothing is asked while the agenda is hidden, or when no Sessions of the ticket overlap', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await craftDaysEvent(request)
  await addTicketType(owner, org, slug, {
    name: 'Wednesday',
    priceCents: 0,
    vatRateBp: 0,
    admits: { kind: 'days', days: ['2099-05-20'] },
  })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Thursday', 1)
  await expect(button(page, 'Register')).toBeEnabled()
  await shot('hidden-agenda')

  await showAgenda(owner, org, slug)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Wednesday', 1)
  await expect(button(page, 'Register')).toBeEnabled()
  await shot('no-overlap')
  await chooseTickets(panel(page), 'Thursday', 1)
  await expect(button(page, 'Continue · Free')).toBeEnabled()
  await shot('overlap')
})
