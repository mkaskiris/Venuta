import type { APIRequestContext, Page } from '@playwright/test'
import {
  addMember,
  addSession,
  addTicketType,
  chooseSessions,
  createEvent,
  createOrg,
  editSession,
  limitToSessions,
  moveToDay,
  publishEvent,
  register,
  showAgenda,
  signedInPerson,
  signInPage,
  ticketsAtDoor,
} from './arrange'
import { chooseTickets, panel, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { openScanner, showCode } from './scan'
import { gotoHydrated, refocus } from './session'
import { screenshots } from './shots'
import { slotOf } from './stack'

const phone = { width: 390, height: 844 }
const craftDays = {
  title: 'Product Craft Days',
  startsAt: '2099-05-20T09:00',
  endsAt: '2099-05-22T17:00',
}
const free = { priceCents: 0, vatRateBp: 0 }
const picks = (count: number) => ({ kind: 'sessions', count }) as const

const agenda = [
  { title: 'Pricing your first product', day: 1, startsAt: '10:45', endsAt: '12:45', places: 3 },
  { title: 'Interviews that change your roadmap', day: 1, startsAt: '10:45', endsAt: '12:45' },
  { title: 'Lunch', day: 1, startsAt: '13:00', endsAt: '14:00', entry: 'open' as const },
  { title: 'Prototyping without a designer', day: 2, startsAt: '09:30', endsAt: '11:00' },
  { title: 'Closing talk', day: 3, startsAt: '16:00', endsAt: '17:00' },
]

/** A Published three-day Event that shows its agenda, with a "Pick" ticket for `count` of its Sessions. */
async function eventWithPicks(
  request: APIRequestContext,
  count: number,
  { shown = true, extra = [] }: { shown?: boolean; extra?: (typeof agenda)[number][] } = {},
) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, craftDays)
  await addTicketType(owner, org, slug, { name: 'Pick', ...free, admits: picks(count) })
  await publishEvent(owner, org, slug)
  const sessions = []
  for (const session of [...agenda, ...extra])
    sessions.push(await addSession(owner, org, slug, session))
  if (shown) await showAgenda(owner, org, slug)
  return { owner, org, slug, sessions }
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
const slotsOn = (page: Page, name: string) =>
  slotOf(page, name).locator('[data-slot=ticket-session]')
const filledOn = (page: Page, name: string) =>
  slotsOn(page, name).and(page.locator('[data-filled]'))

test('an owner sells a ticket for a number of Sessions, which stays once it has sold', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, craftDays)
  await publishEvent(owner, org, slug)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const admits = dialog.getByRole('group', { name: 'What it admits to' })
  const count = admits.getByLabel('How many Sessions the buyer picks')
  const save = dialog.getByRole('button', { name: 'Save ticket type' })
  const listed = page.getByRole('listitem').filter({ hasText: 'General admission' })
  const slots = dialog.locator('[data-slot=ticket-session]')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await listed.getByRole('button', { name: 'Edit' }).click()
  await admits.getByRole('radio', { name: 'A number of Sessions' }).check()
  await expect(admits).toContainText('This Event has no Session that people choose yet')
  await admits.scrollIntoViewIfNeeded()
  await shot('no-sessions-yet')

  await count.fill('21')
  await save.click()
  await expect(admits).toContainText('Enter a whole number from 1 to 20')
  await shot('number-refused')
  await count.fill('3')
  await expect(admits).not.toContainText('Enter a whole number')
  await expect(slots).toHaveCount(3)
  await expect(slots.first()).toContainText('Session 1')
  await slots.first().scrollIntoViewIfNeeded()
  await shot('three')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(listed).toContainText('3 Sessions')
  await expect(listed).toContainText("Can't be bought while the agenda is hidden")
  await shot('agenda-hidden')

  for (const session of agenda.slice(0, 3)) await addSession(owner, org, slug, session)
  await showAgenda(owner, org, slug)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(listed).toContainText('fewer than 3 Sessions are left to pick')
  await shot('too-few')

  for (const session of agenda.slice(3)) await addSession(owner, org, slug, session)
  await register(await signedInPerson(request, 'Ada'), slug)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(listed).toContainText('On sale')
  await listed.getByRole('button', { name: 'Edit' }).click()
  await expect(count).toBeDisabled()
  await expect(count).toHaveValue('3')
  await expect(admits.getByRole('radio', { name: 'The whole Event' })).toBeDisabled()
  await expect(admits).toContainText("its number of Sessions can't change")
  await admits.scrollIntoViewIfNeeded()
  await shot('sold')
  await page.setViewportSize(phone)
  await fitsViewport(page)
  await shot('sold-on-a-phone')
})

test('an owner keeps a masterclass out of the ticket, which can only cover more once it has sold', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, craftDays)
  await publishEvent(owner, org, slug)
  for (const session of agenda) await addSession(owner, org, slug, session)
  await showAgenda(owner, org, slug)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const covers = dialog.getByRole('group', { name: 'Which Sessions it covers' })
  const only = covers.getByRole('radio', { name: 'Only the ones I choose' })
  const any = covers.getByRole('radio', { name: 'Any Session people choose' })
  const session = (title: string) => covers.getByRole('checkbox', { name: title })
  const save = dialog.getByRole('button', { name: 'Save ticket type' })
  const listed = page.getByRole('listitem').filter({ hasText: 'General admission' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await listed.getByRole('button', { name: 'Edit' }).click()
  await expect(any).toBeChecked()
  await only.check()
  await expect(covers.getByRole('checkbox')).toHaveCount(4)
  await expect(session('Lunch')).toHaveCount(0)
  await save.click()
  await expect(covers).toContainText('Pick at least one Session')
  await covers.scrollIntoViewIfNeeded()
  await shot('list-missing')

  const admits = dialog.getByRole('group', { name: 'What it admits to' })
  await admits.getByRole('radio', { name: 'A number of Sessions' }).check()
  await admits.getByLabel('How many Sessions the buyer picks').fill('2')
  await session('Pricing').check()
  await save.click()
  await expect(covers).toContainText('or as many as the buyer picks')
  await covers.scrollIntoViewIfNeeded()
  await shot('list-too-short')
  await session('Prototyping').check()
  await expect(covers).not.toContainText('as many as the buyer picks')
  await session('Pricing').uncheck()
  await session('Prototyping').uncheck()
  await admits.getByRole('radio', { name: 'Some days' }).check()
  await admits.getByRole('checkbox', { name: '20 May' }).check()
  await expect(covers.getByRole('checkbox')).toHaveCount(2)
  await admits.getByRole('radio', { name: 'The whole Event' }).check()
  await session('Pricing').check()
  await session('Closing talk').check()
  await covers.scrollIntoViewIfNeeded()
  await shot('list')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(listed).toContainText('Covers only Pricing your first product, Closing talk')
  await shot('list-saved')

  await register(await signedInPerson(request, 'Ada'), slug)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await listed.getByRole('button', { name: 'Edit' }).click()
  await expect(session('Pricing')).toBeDisabled()
  await session('Prototyping').check()
  await expect(any).toBeEnabled()
  await expect(covers).toContainText('you can add Sessions but not take them away')
  await covers.scrollIntoViewIfNeeded()
  await shot('list-sold')
  await any.check()
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(listed).not.toContainText('Covers only')
  await listed.getByRole('button', { name: 'Edit' }).click()
  await expect(only).toBeDisabled()
  await expect(covers).toContainText('keeps covering any Session')
  await page.setViewportSize(phone)
  await fitsViewport(page)
  await covers.scrollIntoViewIfNeeded()
  await shot('any-sold-on-a-phone')
})

test('an owner still edits a sold ticket whose only listed Session opened to everyone', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, craftDays)
  await publishEvent(owner, org, slug)
  const [opening] = agenda
  if (!opening) throw new Error('No Session')
  const session = await addSession(owner, org, slug, opening)
  await addSession(owner, org, slug, { ...opening, title: 'Masterclass' })
  await limitToSessions(slug, 'General admission', [session])
  await register(await signedInPerson(request, 'Ada'), slug)
  await editSession(owner, org, slug, session, { entry: 'open', places: null })
  const dialog = page.getByRole('dialog')
  const listed = page.getByRole('listitem').filter({ hasText: 'General admission' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await expect(listed).toContainText('Covers no Session that people choose')
  await listed.getByRole('button', { name: 'Edit' }).click()
  await expect(dialog.getByRole('checkbox', { name: 'Masterclass' })).not.toBeChecked()
  await dialog.getByLabel('Description').fill('Doors at nine')
  await dialog.getByRole('button', { name: 'Save ticket type' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(listed).toContainText('Covers no Session that people choose')
})

test('staff see how many Sessions a ticket is for', async ({ page, request }) => {
  const { owner, org, slug, sessions } = await eventWithPicks(request, 3)
  await limitToSessions(slug, 'Pick', sessions.slice(0, 4))
  await addMember(owner, org, await signInPage(page, 'Stan Staff'), 'staff')
  const shot = screenshots(page)
  const listed = page.getByRole('listitem').filter({ hasText: 'Pick' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)

  await expect(listed).toContainText('3 Sessions')
  await expect(listed).toContainText(
    'Covers only Interviews that change your roadmap, Pricing your first product, Prototyping without a designer',
  )
  await expect(listed.getByRole('button')).toHaveCount(0)
  await shot('staff')
})

test('a person buys a ticket for 3 Sessions, picks them and sees them on the ticket', async ({
  page,
  request,
}) => {
  const { slug } = await eventWithPicks(request, 3)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(panel(page)).toContainText('3 Sessions')
  await chooseTickets(panel(page), 'Pick', 1)
  await expect(slotsOn(page, 'Pick')).toHaveCount(3)
  await shot('tickets')
  await button(page, 'Continue · Free').click()

  await expect(panel(page).getByRole('heading', { name: 'Choose Sessions' })).toBeFocused()
  await expect(panel(page)).toContainText('Pick any 3')
  await expect(panel(page).getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(button(page, 'Pick 3 more')).toBeDisabled()
  // Open to everyone who has the whole Event, so there is nothing to pick.
  await expect(row(page, 'Lunch')).toHaveCount(0)
  await shot('none-picked')

  await tick(page, 'Closing talk').click()
  await expect(button(page, 'Pick 2 more')).toBeDisabled()
  await shot('one-picked')
  await tick(page, 'Pricing').click()
  await expect(filledOn(page, 'Pick')).toHaveText([/Wed 20 May.*Pricing/, /Fri 22 May.*Closing/])
  await expect(row(page, 'Interviews')).toContainText('Same time as Pricing')
  await expect(button(page, 'Pick 1 more')).toBeDisabled()
  await shot('two-picked')
  await tick(page, 'Interviews').click()
  await expect(tick(page, 'Prototyping')).toBeDisabled()
  await expect(button(page, 'Register')).toBeEnabled()
  await shot('all-picked')
  await tick(page, 'Interviews').click()
  await tick(page, 'Prototyping').click()

  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(page.locator('main [data-position="0"] [data-filled]')).toHaveText([
    /Pricing/,
    /Prototyping/,
    /Closing/,
  ])
  await shot('my-tickets')
  await page.setViewportSize(phone)
  await fitsViewport(page)
  await shot('my-tickets-on-a-phone')
})

test('a ticket whose list has exactly its number of Sessions comes with them picked', async ({
  page,
  request,
}) => {
  const { slug, sessions } = await eventWithPicks(request, 2)
  const listed = sessions.filter(({ title }) => /^(Pricing|Closing)/.test(title))
  await limitToSessions(slug, 'Pick', listed)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Pick', 1)
  await button(page, 'Continue · Free').click()
  await expect(panel(page).getByRole('checkbox')).toHaveCount(2)
  await expect(tick(page, 'Pricing')).toBeChecked()
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await shot('picked-for-you')
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('tickets whose list shrinks to exactly their number come back with those picked, and none is skipped unseen', async ({
  page,
  request,
}) => {
  const { slug, sessions } = await eventWithPicks(request, 2)
  const listed = (titles: RegExp) => sessions.filter(({ title }) => titles.test(title))
  await limitToSessions(slug, 'Pick', listed(/^(Pricing|Prototyping|Closing)/))
  await signInPage(page, 'Ada King')

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Pick', 3)
  await button(page, 'Continue · Free').click()
  for (const next of ['Next: ticket 2', 'Next: ticket 3', null]) {
    await tick(page, 'Pricing').click()
    await tick(page, 'Closing talk').click()
    if (next) await button(page, next).click()
  }
  await limitToSessions(slug, 'Pick', listed(/^(Prototyping|Closing)/))
  await button(page, 'Register').click()

  await expect(panel(page).getByRole('alert')).toContainText('Pick covers fewer Sessions now')
  await button(page, 'Continue · Free').click()
  await button(page, 'Ticket 3').click()
  await button(page, 'Next: ticket 2').click()
  await expect(tick(page, 'Prototyping')).toBeChecked()
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await button(page, 'Next: ticket 3').click()
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('with a number of 1, picking another replaces the first, on a phone', async ({
  page,
  request,
}) => {
  const { slug } = await eventWithPicks(request, 1)
  await signInPage(page, 'Ada King')
  await page.setViewportSize(phone)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Get ticket' }).click()
  await chooseTickets(panel(page), 'General admission', 0)
  await chooseTickets(panel(page), 'Pick', 2)
  await button(page, 'Continue · Free').click()
  await expect(panel(page)).toContainText('Pick one.')
  await tick(page, 'Pricing').click()
  await expect(button(page, 'Next: ticket 2')).toBeEnabled()
  await shot('first')
  await tick(page, 'Closing talk').click()
  await expect(tick(page, 'Pricing')).not.toBeChecked()
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await fitsViewport(page)
  await shot('replaced')

  // A ticket left without its Session is gone back to before the Order can be sent.
  await tick(page, 'Closing talk').click()
  await button(page, 'Ticket 2').click()
  await tick(page, 'Prototyping').click()
  await button(page, 'Next: ticket 1').click()
  await expect(button(page, 'Ticket 1')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Pick 1 more')).toBeDisabled()
  await tick(page, 'Pricing').click()
  await button(page, 'Next: ticket 2').click()
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('after a picked Session moved, the page shows the new time and the Buyer can order again', async ({
  page,
  request,
}) => {
  const { owner, org, slug, sessions } = await eventWithPicks(request, 2)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Pick', 1)
  await button(page, 'Continue · Free').click()
  await tick(page, 'Pricing').click()
  await tick(page, 'Closing talk').click()
  await shot('picked')
  const closing = sessions.at(-1)
  if (!closing) throw new Error('No Session')
  await editSession(owner, org, slug, closing, { startsAt: '14:30', endsAt: '15:30' })
  await button(page, 'Register').click()

  await expect(panel(page).getByRole('alert')).toContainText(
    'Closing talk has moved to another time',
  )
  await expect(row(page, 'Closing talk')).toContainText('2:30')
  await expect(tick(page, 'Closing talk')).toBeChecked()
  await expect(tick(page, 'Pricing')).toBeChecked()
  await expect(filledOn(page, 'Pick').last()).toContainText('2:30')
  await tick(page, 'Closing talk').scrollIntoViewIfNeeded()
  await shot('moved')
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('a ticket that can no longer be bought is never left out of an Order unseen', async ({
  page,
  request,
}) => {
  const { slug, sessions } = await eventWithPicks(request, 4)
  await page.clock.install()
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Pick', 1)
  await chooseTickets(panel(page), 'General admission', 1)
  await button(page, 'Continue · Free').click()
  const next = panel(page).getByRole('button', { name: /^(Next: ticket 2|Register)$/ })
  // All four are picked already, as there are no others.
  await panel(page)
    .getByRole('button', { name: /^Ticket \d$/ })
    .first()
    .click()
  await expect(next).toBeEnabled()
  const [pricing] = sessions
  if (!pricing) throw new Error('No Session')
  for (const name of ['One', 'Two', 'Three']) {
    const person = await signedInPerson(request, name)
    await register(person, slug)
    await chooseSessions(person, slug, [pricing])
  }
  await refocus(page, 'event/getPublished')

  await expect(panel(page).getByRole('heading', { name: 'Tickets' })).toBeFocused()
  await expect(panel(page).getByRole('alert')).toContainText(
    'Pricing your first product is full now, and Pick has too few other Sessions left',
  )
  await expect(panel(page)).toContainText('Too few Sessions left')
  await expect(quantityOf(panel(page), 'General admission')).toHaveText('1')
  await shot('dropped')
  // The Buyer has seen what is left of it, so they can go on.
  await button(page, 'Continue · Free').click()
  await expect(panel(page).getByRole('alert')).toHaveCount(0)
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
})

test('a ticket whose Sessions can’t be picked says why it isn’t sold', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await eventWithPicks(request, 5, { shown: false })
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(panel(page)).toContainText('On sale once the agenda is shown')
  await expect(quantityOf(panel(page), 'Pick')).toHaveCount(0)
  await expect(slotOf(page, 'Pick')).toContainText('No agenda yet')
  await shot('agenda-hidden')

  await showAgenda(owner, org, slug)
  await gotoHydrated(page, `/events/${slug}`)
  await expect(slotOf(page, 'Pick')).toContainText('Too few Sessions left')
  await expect(quantityOf(panel(page), 'Pick')).toHaveCount(0)
  await expect(quantityOf(panel(page), 'General admission')).toHaveCount(1)
  await shot('too-few')
})

test('a holder swaps a Session, and saves only with the full number', async ({ page, request }) => {
  const { slug } = await eventWithPicks(request, 2)
  await signInPage(page, 'Ada King')
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Pick', 1)
  await button(page, 'Continue · Free').click()
  await tick(page, 'Pricing').click()
  await tick(page, 'Closing talk').click()
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
  const dialog = page.getByRole('dialog')
  const inDialog = (title: string) => dialog.getByRole('checkbox', { name: starting(title) })
  const shot = screenshots(page)

  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await page.getByRole('button', { name: 'Change Sessions' }).click()
  await expect(inDialog('Prototyping')).toBeDisabled()
  await shot('full')
  await inDialog('Closing talk').click()
  await expect(dialog.getByRole('button', { name: 'Pick 1 more' })).toBeDisabled()
  await shot('one-short')
  await inDialog('Prototyping').click()
  await dialog.getByRole('button', { name: 'Save Sessions' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page.locator('main [data-position="0"] [data-filled]')).toHaveText([
    /Pricing/,
    /Prototyping/,
  ])
  await shot('swapped')
})

test('a ticket for more Sessions than fit shows the first and how many more', async ({
  page,
  request,
}) => {
  const extra = [1, 2, 3, 4].map((at) => ({
    title: `Office hours ${at}`,
    day: 2,
    startsAt: `1${at + 1}:00`,
    endsAt: `1${at + 1}:30`,
  }))
  const { slug } = await eventWithPicks(request, 8, { extra })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(panel(page), 'Pick', 1)
  await button(page, 'Continue · Free').click()

  // All that can be picked are picked, as there are exactly 8.
  await expect(panel(page).getByRole('checkbox', { checked: true })).toHaveCount(8)
  await expect(slotsOn(page, 'Pick')).toHaveCount(4)
  await expect(slotOf(page, 'Pick')).toContainText('+4 more')
  await shot('eight')
  await button(page, 'Register').click()
  await expect(page.getByText("You're registered").first()).toBeVisible()
  await page.setViewportSize(phone)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(page.locator('main [data-position="0"]')).toContainText('+4 more')
  await fitsViewport(page)
  await shot('my-tickets')
})

test('a scan at the entrance shows the ticket’s Sessions of today, and refuses it on another day', async ({
  page,
  request,
}) => {
  const door = await ticketsAtDoor(
    page,
    request,
    { endsAt: '2099-05-22T17:00', admits: picks(2) },
    [
      { title: 'Pricing', day: 1, startsAt: '10:45', endsAt: '12:45' },
      { title: 'Closing', day: 1, startsAt: '16:00', endsAt: '17:00' },
    ],
  )
  await moveToDay(door.slug, 1)
  await page.setViewportSize(phone)
  await showCode(page, door.named)
  const shot = screenshots(page)

  const dialog = await openScanner(page, door.url)
  await expect(dialog.getByText('Checked in', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('alert')).toContainText("Today's Sessions")
  await expect(dialog.getByRole('alert').getByRole('listitem')).toHaveText([/Pricing/, /Closing/])
  await shot('checked-in')

  await moveToDay(door.slug, 3)
  await showCode(page, door.unnamed)
  const later = await openScanner(page, door.url)
  await expect(later.getByRole('alert')).toContainText(
    /Not for today. This ticket is for \w{3} \d+/,
  )
  await shot('another-day')
})
