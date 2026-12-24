import type { Locator, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addMember,
  addSession,
  addSpeaker,
  createEvent,
  createOrg,
  editEvent,
  publishEvent,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated, holdRequest } from './session'
import { screenshots } from './shots'

const keynote = {
  title: 'Opening keynote',
  description: 'Where the industry goes next.',
  day: 1,
  startsAt: '09:00',
  endsAt: '10:00',
  room: 'Hall A',
}

const main = (page: Page) => page.getByRole('main')
const sessions = (page: Page) => main(page).getByRole('listitem')
const days = (page: Page) => main(page).getByRole('heading', { level: 3 })
/** Waits for a dialog to finish fading in, so a still shows it whole. */
const settled = (dialog: Locator) =>
  dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
const save = (dialog: Locator) => dialog.getByRole('button', { name: 'Save Session' })
/** Comes back to the tab once what it shows is stale, which refetches it. Needs a faked clock. */
async function refocus(page: Page, query: 'sessions' | 'get') {
  await page.clock.fastForward(31_000)
  const refetched = page.waitForResponse(`**/api/rpc/event/${query}*`)
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await (await refetched).finished()
}

test('an owner builds the agenda of a Draft by day, and it moves with the start date', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper' })
  await addSession(owner, org, slug, {
    ...keynote,
    title: 'Lunch',
    startsAt: '12:30',
    endsAt: '13:30',
    room: '',
  })
  const url = `/orgs/${org.slug}/events/${slug}`
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const sections = page.getByRole('navigation', { name: 'Event sections' })

  await gotoHydrated(page, url)
  await page.getByRole('link', { name: /^Agenda 1 added Done$/ }).click()
  await expect(days(page)).toHaveText(['Day 1 · Wednesday 20 May'])

  await page.getByRole('button', { name: 'Add Session' }).click()
  await dialog.getByLabel('Title').fill(keynote.title)
  await dialog.getByLabel('Starts').fill('09:00')
  await dialog.getByLabel('Ends').fill('09:00')
  await save(dialog).click()
  await expect(dialog.getByText('Enter an end time that differs from the start.')).toBeVisible()
  await dialog.getByLabel('Ends').fill('10:00')
  await dialog.getByLabel('Room').fill('Hall A')
  await dialog.getByLabel('Grace Hopper').check()
  await dialog.getByLabel('Ada Lovelace').check()
  await expect(
    dialog.getByText('They show in this order: Grace Hopper, Ada Lovelace.'),
  ).toBeVisible()
  await expect(dialog.getByLabel('Day').getByRole('option')).toHaveText([
    'Tue 19 May',
    'Day 1 · Wed 20 May',
    'Thu 21 May',
  ])
  await settled(dialog)
  await shot('adding')
  await save(dialog).click()
  await expect(sessions(page)).toHaveText([
    /^9:00.AM – 10:00.AMOpening keynoteHall A · Grace Hopper, Ada Lovelace/,
    /Lunch/,
  ])

  await page.getByRole('button', { name: 'Add Session' }).click()
  await dialog.getByLabel('Title').fill('Welcome dinner')
  await dialog.getByLabel('Day').selectOption('Tue 19 May')
  await dialog.getByLabel('Starts').fill('21:00')
  await dialog.getByLabel('Ends').fill('00:30')
  await save(dialog).click()
  await expect(days(page)).toHaveText(['Tuesday 19 May', 'Day 1 · Wednesday 20 May'])
  await expect(sessions(page).first()).toContainText('(next day)')
  await shot('built')

  await page.getByRole('button', { name: 'Edit Opening keynote' }).click()
  await expect(dialog.getByLabel('Starts')).toHaveValue('09:00')
  await dialog.getByLabel('Grace Hopper').uncheck()
  await dialog.getByLabel('Day').selectOption('Thu 21 May')
  await save(dialog).click()
  await expect(days(page)).toHaveText([
    'Tuesday 19 May',
    'Day 1 · Wednesday 20 May',
    'Thursday 21 May',
  ])
  await expect(sessions(page).last()).toContainText('Hall A · Ada Lovelace')

  await page.getByRole('button', { name: 'Delete Lunch' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Delete Lunch?' })
  await settled(confirm)
  await shot('confirm-delete')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(sessions(page)).toHaveText([/Welcome dinner/, /Opening keynote/])

  await sections.getByRole('link', { name: 'Details' }).click()
  const start = page.getByLabel('Starts')
  await expect(start).toHaveAccessibleDescription(
    "Times are in the Event's time zone. If you change the date, the agenda moves with it.",
  )
  await page.getByText('the agenda moves with it').scrollIntoViewIfNeeded()
  await shot('details-hint')
  await start.fill('2099-06-01T09:00')
  await page.getByLabel('Ends').fill('2099-06-03T17:00')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await sections.getByRole('link', { name: 'Agenda' }).click()
  await expect(days(page)).toHaveText(['Sunday 31 May', 'Day 2 · Tuesday 2 June'])
  await shot('moved')

  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await page.getByRole('button', { name: 'Edit Opening keynote' }).click()
  await fitsViewport(page)
  await settled(dialog)
  await shot('phone')
})

test('an owner whose Session or Speaker changed elsewhere reloads and saves', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const ada = await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  const { id: sessionId } = await addSession(owner, org, slug, keynote)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const changed = 'This Session changed since you opened it. Reload to see the latest version.'

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  await page.getByRole('button', { name: 'Edit Opening keynote' }).click()
  const session = { ...keynote, title: 'Closing keynote' }
  await owner.rpc('event/updateSession', { ...event, sessionId, version: 0, session })
  await dialog.getByLabel('Room').fill('Hall B')
  await save(dialog).click()
  await expect(dialog.getByRole('alert')).toContainText(changed)
  await expect(dialog.getByLabel('Room')).toHaveValue('Hall B')
  await dialog.getByRole('button', { name: 'Reload' }).scrollIntoViewIfNeeded()
  await shot('edit-refused')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(dialog.getByLabel('Title')).toHaveValue('Closing keynote')

  await dialog.getByLabel('Ada Lovelace').check()
  await owner.rpc('event/removeSpeaker', { ...event, speakerId: ada.id, version: 0 })
  await save(dialog).click()
  await expect(dialog.getByRole('alert')).toContainText('no longer on the Event')
  const gone = dialog.getByLabel('Ada Lovelace (no longer on the Event)')
  await expect(gone).toBeChecked()
  await shot('speaker-removed')
  await gone.click()
  await expect(gone).toHaveCount(0)
  await save(dialog).click()
  await expect(dialog).toHaveCount(0)
  await expect(sessions(page)).toHaveText([/Closing keynoteHall A/])
})

test('a refetch under an open edit that deletes or moves its Session keeps what is typed', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { id: sessionId } = await addSession(owner, org, slug, keynote)
  const dialog = page.getByRole('dialog')

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  await page.getByRole('button', { name: 'Edit Opening keynote' }).click()
  await dialog.getByLabel('Description').fill('A long draft.')
  const session = { ...keynote, day: 2 }
  await owner.rpc('event/updateSession', { ...event, sessionId, version: 0, session })
  await refocus(page, 'sessions')
  await owner.rpc('event/deleteSession', { ...event, sessionId, version: 1 })
  await refocus(page, 'sessions')
  await save(dialog).click()
  await expect(dialog.getByRole('alert')).toContainText('This Session changed since you opened it.')
  await expect(dialog.getByLabel('Description')).toHaveValue('A long draft.')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('No Sessions yet.')).toBeVisible()
})

test('Reload shows a Speaker added meanwhile as picked, and marks one removed meanwhile', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { id: sessionId } = await addSession(owner, org, slug, keynote)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const reload = dialog.getByRole('button', { name: 'Reload' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  await page.getByRole('button', { name: 'Edit Opening keynote' }).click()
  const ada = await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  const session = { ...keynote, speakerIds: [ada.id] }
  await owner.rpc('event/updateSession', { ...event, sessionId, version: 0, session })
  await save(dialog).click()
  await reload.click()
  await expect(dialog.getByLabel('Ada Lovelace', { exact: true })).toBeChecked()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog.getByLabel('Ada Lovelace').scrollIntoViewIfNeeded()
  await shot('reloaded-with-new-speaker')
  await save(dialog).click()
  await expect(dialog).toHaveCount(0)
  await expect(sessions(page)).toHaveText([/Hall A · Ada Lovelace/])

  await page.getByRole('button', { name: 'Edit Opening keynote' }).click()
  await owner.rpc('event/updateSession', { ...event, sessionId, version: 2, session })
  await save(dialog).click()
  // Removed once the Session is read, so the form gets a Session that still names her.
  const release = await holdRequest(page, '**/api/rpc/event/speakers*')
  const read = page.waitForResponse('**/api/rpc/event/sessions*')
  await reload.click()
  await (await read).finished()
  await owner.rpc('event/removeSpeaker', { ...event, speakerId: ada.id, version: 0 })
  release()
  await expect(dialog.getByLabel('Ada Lovelace (no longer on the Event)')).toBeChecked()
  await shot('reloaded-with-removed-speaker')
})

for (const { action, title } of [
  { action: 'Add Session', title: 'Closing party' },
  { action: 'Edit Opening keynote', title: 'Opening keynote' },
]) {
  test(`${action} keeps the picked day when the Event is shortened meanwhile`, async ({ page }) => {
    const owner = await signInPage(page, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, {
      title: 'Tech Summit',
      endsAt: '2099-05-22T17:00',
    })
    await addSession(owner, org, slug, keynote)
    const shot = screenshots(page)
    const dialog = page.getByRole('dialog')
    const day = dialog.getByLabel('Day')

    await page.clock.install()
    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
    await page.getByRole('button', { name: action }).click()
    await dialog.getByLabel('Title').fill(title)
    await dialog.getByLabel('Starts').fill('18:00')
    await dialog.getByLabel('Ends').fill('19:00')
    await day.selectOption('Day 3 · Fri 22 May')
    await editEvent(owner, org, slug, { title: 'Tech Summit' })
    await refocus(page, 'get')
    await expect(day.getByRole('option')).toHaveText([
      'Tue 19 May',
      'Day 1 · Wed 20 May',
      'Thu 21 May',
      'Fri 22 May',
    ])
    await expect(day.getByRole('option', { selected: true })).toHaveText('Fri 22 May')
    await shot('event-shortened')
    await save(dialog).click()
    await expect(days(page).last()).toHaveText('Friday 22 May')
    await expect(sessions(page).last()).toContainText(title)
  })
}

test('staff see the agenda but cannot change it, and visitors do not see it', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const { id } = await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  await addSession(owner, org, slug, { ...keynote, speakerIds: [id] })
  await addMember(owner, org, await signInPage(page, 'Sam Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(page.getByText("Visitors can't see the agenda.")).toBeVisible()
  await expect(sessions(page)).toContainText('Hall A · Ada Lovelace')
  await expect(sessions(page)).toContainText(keynote.description)
  await expect(main(page).getByRole('button')).toHaveCount(0)
  await shot('read-only')

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText('Ada Lovelace')).toBeVisible()
  await expect(page.getByText(keynote.title)).toHaveCount(0)
})

/** The agenda part of an Event's public page. */
const publicAgenda = (page: Page) =>
  main(page).locator('section', {
    has: page.getByRole('heading', { name: 'Agenda', exact: true }),
  })

test('an owner builds the agenda of a Published Event unseen, shows it, moves the Event and hides it again', async ({
  page,
  browser,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const ada = await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  const visitor = await (await browser.newContext()).newPage()
  const shot = screenshots(page)
  const visitorShot = screenshots(visitor)
  const dialog = page.getByRole('dialog')
  const sections = page.getByRole('navigation', { name: 'Event sections' })
  const show = page.getByRole('button', { name: 'Show to visitors' })
  const hide = page.getByRole('button', { name: 'Hide from visitors' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  await page.getByRole('button', { name: 'Add Session' }).click()
  await dialog.getByLabel('Title').fill(keynote.title)
  await dialog.getByLabel('Starts').fill('09:00')
  await dialog.getByLabel('Ends').fill('10:00')
  await dialog.getByLabel('Room').fill('Hall A')
  await dialog.getByLabel('Ada Lovelace').check()
  await dialog.getByLabel('Description').fill(keynote.description)
  await save(dialog).click()
  await expect(sessions(page)).toHaveText([/Opening keynote/])
  await expect(page.getByText("Visitors can't see the agenda.")).toBeVisible()
  await shot('hidden')
  await gotoHydrated(visitor, `/events/${slug}`)
  await expect(visitor.getByText('Ada Lovelace')).toBeVisible()
  await expect(publicAgenda(visitor)).toHaveCount(0)

  await show.click()
  await expect(page.getByText('Visitors can see the agenda.')).toBeVisible()
  await expect(hide).toBeEnabled()
  await shot('shown')
  await gotoHydrated(visitor, `/events/${slug}`)
  await expect(publicAgenda(visitor).getByRole('listitem')).toHaveText([
    /^9:00.AM – 10:00.AM · Hall AOpening keynoteAda LovelaceWhere the industry goes next\.$/,
  ])
  await expect(publicAgenda(visitor).getByRole('heading', { level: 3 })).toHaveCount(0)
  await publicAgenda(visitor).scrollIntoViewIfNeeded()
  await visitorShot('public-one-day')

  await addSession(owner, org, slug, { ...keynote, title: 'Welcome dinner', day: 0 })
  // Right after the switch, without a reload.
  await sections.getByRole('link', { name: 'Details' }).click()
  await page.getByLabel('Starts').fill('2099-06-01T09:00')
  await page.getByLabel('Ends').fill('2099-06-01T17:00')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await gotoHydrated(visitor, `/events/${slug}`)
  await expect(publicAgenda(visitor).getByRole('heading', { level: 3 })).toHaveText([
    'Sunday 31 May',
    'Day 1 · Monday 1 June',
  ])
  await publicAgenda(visitor).scrollIntoViewIfNeeded()
  await visitorShot('public-moved')
  await visitor.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(visitor)

  await publicAgenda(visitor).getByRole('link', { name: 'Ada Lovelace' }).click()
  await expect(visitor).toHaveURL(`/events/${slug}/speakers/${ada.id}`)
  await expect(visitor.getByRole('heading', { name: 'Sessions' })).toBeVisible()
  await expect(sessions(visitor)).toHaveText([
    /^Day 1 · Monday 1 June · 9:00.AM – 10:00.AM · Hall AOpening keynoteWhere/,
  ])
  await fitsViewport(visitor)
  await visitorShot('speaker-page')

  await sections.getByRole('link', { name: 'Agenda' }).click()
  await hide.click()
  await expect(show).toBeEnabled()
  await expect(page.getByText("Visitors can't see the agenda.")).toBeVisible()
  await visitor.reload()
  await expect(visitor.getByRole('heading', { level: 1, name: 'Ada Lovelace' })).toBeVisible()
  await expect(sessions(visitor)).toHaveCount(0)
  await gotoHydrated(visitor, `/events/${slug}`)
  await expect(visitor.getByText('Ada Lovelace')).toBeVisible()
  await expect(publicAgenda(visitor)).toHaveCount(0)
  await visitor.context().close()
})

test('a Draft’s preview has the agenda once it is shown and has a Session, without links', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const preview = page.getByRole('link', { name: 'Preview public page' })
  const inPreview = page.getByRole('heading', { level: 2, name: 'Speakers' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  await page.getByRole('button', { name: 'Show to visitors' }).click()
  await expect(page.getByText('visitors see nothing until it has a Session')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hide from visitors' })).toBeEnabled()
  await shot('shown-without-sessions')
  await preview.click()
  await expect(inPreview).toBeVisible()
  await expect(publicAgenda(page)).toHaveCount(0)
  await inPreview.scrollIntoViewIfNeeded()
  await shot('preview-without-sessions')
  await page.goBack()

  // Saved right after the preview was cached without it.
  await page.getByRole('button', { name: 'Add Session' }).click()
  await dialog.getByLabel('Title').fill('Panel')
  await dialog.getByLabel('Starts').fill('22:00')
  await dialog.getByLabel('Ends').fill('01:00')
  await dialog.getByLabel('Ada Lovelace').check()
  await save(dialog).click()
  await expect(sessions(page)).toHaveText([/Panel/])
  await expect(
    page.getByText('Visitors will see the agenda once the Event is published.'),
  ).toBeVisible()
  await shot('shown-on-a-draft')
  await preview.click()
  await expect(publicAgenda(page).getByRole('listitem')).toHaveText([
    /\(next day\)PanelAda Lovelace$/,
  ])
  await expect(publicAgenda(page).getByRole('link')).toHaveCount(0)
  await publicAgenda(page).scrollIntoViewIfNeeded()
  await shot('preview')
  await page.goBack()

  await page
    .getByRole('navigation', { name: 'Event sections' })
    .getByRole('link', { name: 'Speakers' })
    .click()
  await page.getByRole('button', { name: 'Remove Ada Lovelace' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Remove Ada Lovelace?' })
  await expect(
    confirm.getByText('These Sessions stay on the agenda without them: Panel.'),
  ).toBeVisible()
  await settled(confirm)
  await shot('confirm-remove-speaker')
})

test('an owner whose Event changed elsewhere reloads and then shows its agenda', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const show = page.getByRole('button', { name: 'Show to visitors' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  await renameEvent(owner, org, slug, 'Tech Summit Athens')
  await show.click()
  await expect(page.getByRole('alert')).toContainText('changed')
  await shot('refused')
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await show.click()
  await expect(page.getByRole('button', { name: 'Hide from visitors' })).toBeVisible()
})
