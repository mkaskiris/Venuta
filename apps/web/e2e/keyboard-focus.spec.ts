import type { Page } from '@playwright/test'
import { images } from '@venuta/core/testing'
import {
  addMember,
  addPerformer,
  addSession,
  addTicketType,
  cancelTicket,
  checkIn as checkInTicket,
  createEvent,
  createOrg,
  invite,
  newEmail,
  publishEvent,
  publishedEvent,
  register,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { oneMore, panel } from './buying'
import { expect, test } from './fixtures'
import { cropper, pick, pickerOf, placeOf, quadrants, removeOf } from './image-picker'
import { menuOf } from './menu'
import { gotoHydrated, holdRequest, reloadHydrated } from './session'
import { screenshots } from './shots'

/** Counts the page's requests to the oRPC `procedure`, e.g. `event/update`. */
function countRequests(page: Page, procedure: string) {
  const sent = { count: 0 }
  page.on('request', (request) => {
    if (request.url().endsWith(`/api/rpc/${procedure}`)) sent.count += 1
  })
  return sent
}

/** Fails the next request to the oRPC `procedure`, once the returned function is called. */
async function holdFailure(page: Page, procedure: string) {
  const url = `**/api/rpc/${procedure}`
  await page.route(url, (route) => route.fulfill({ status: 500 }), { times: 1 })
  return holdRequest(page, url)
}

/** The keyboard's repeats while `key` stays down, after `keyboard.down(key)`. */
async function keepHolding(page: Page, key = 'Enter') {
  // Playwright sends each `down` of a key that is already down as a repeat.
  for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down(key)
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

test('an owner keeps the focus on Save on the Event form, which sends one save, also when it fails', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const saves = countRequests(page, 'event/update')
  const saving = button(page, 'Saving…')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await page.getByLabel('Title').fill('Tech Summit 2027')
  await button(page, 'Save').focus()
  const fail = await holdFailure(page, 'event/update')
  await page.keyboard.press('Enter')
  await expect(saving).toBeDisabled()
  await expect(saving).toBeFocused()
  await expect(saving).toHaveCSS('opacity', '0.5')
  await page.keyboard.press('Enter')
  await saving.click({ force: true })
  await expect(saving).toBeFocused()
  await shot('saving')
  fail()
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(button(page, 'Save')).toBeEnabled()
  await expect(button(page, 'Save')).toBeFocused()
  expect(saves.count).toBe(1)
  await shot('save-failed')

  const save = await holdRequest(page, '**/api/rpc/event/update')
  await page.keyboard.press('Enter')
  await expect(saving).toBeDisabled()
  // Enter in a field presses the form's Save too.
  await page.getByLabel('Title').press('Enter')
  await saving.focus()
  save()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(button(page, 'Save')).toBeFocused()
  expect(saves.count).toBe(2)
  await shot('saved')
})

test('an owner keeps the focus on Save in a Performer’s dialog when the save fails', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPerformer(owner, org, slug, { name: 'Ada Lovelace' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await button(page, 'Edit Ada Lovelace').click()
  await dialog.getByLabel('Headline').fill('Countess')
  await button(page, 'Save person').focus()
  const fail = await holdFailure(page, 'event/updatePerformer')
  await page.keyboard.press('Enter')
  await expect(button(page, 'Saving…')).toBeFocused()
  // The ✕ and Escape wait for the save too.
  await button(page, 'Close').press('Enter')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await button(page, 'Saving…').focus()
  fail()
  await expect(dialog.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(button(page, 'Save person')).toBeEnabled()
  await expect(button(page, 'Save person')).toBeFocused()
  await shot('save-failed')
})

test('staff keep the focus on an attendee they check in and undo, also when it fails', async ({
  page,
  request,
}) => {
  const staff = await signInPage(page, 'Sam Staff')
  // The owner and then each attendee share `request`'s cookies, so each finishes before the next.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  const bo = await signedInPerson(request, 'Bo Attendee')
  await register(bo, slug)
  await checkInTicket(bo.email)
  const shot = screenshots(page)
  const checkIns = countRequests(page, 'event/checkIn')
  const checkIn = button(page, 'Check in Ada Attendee')
  const undo = button(page, "Undo Ada Attendee's check-in")

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await checkIn.focus()
  const fail = await holdFailure(page, 'event/checkIn')
  await page.keyboard.press('Enter')
  await expect(checkIn).toBeDisabled()
  await expect(checkIn).toHaveCSS('opacity', '0.5')
  await page.keyboard.press('Enter')
  await expect(checkIn).toBeFocused()
  await shot('checking-in')
  fail()
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(checkIn).toBeEnabled()
  await expect(checkIn).toBeFocused()
  expect(checkIns.count).toBe(1)
  await shot('check-in-failed')

  await page.keyboard.press('Enter')
  await expect(undo).toBeEnabled()
  await expect(undo).toBeFocused()
  await shot('checked-in')
  await page.keyboard.press('Enter')
  await expect(checkIn).toBeEnabled()
  await expect(checkIn).toBeFocused()
  await shot('undone')

  await page.getByLabel('Attendance').selectOption({ label: 'Not checked in' })
  // The last results stay until the filter answers, but can't be used.
  await expect(page.getByRole('row', { name: /^Bo Attendee/ })).toHaveCount(0)
  await checkIn.press('Enter')
  await expect(checkIn).toHaveCount(0)
  await expect(heading(page, 'Attendees')).toBeFocused()
})

test('an invited Person keeps their place on the home page while accepting invitations', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const [acme, globex] = [
    await createOrg(owner, { name: 'Acme' }),
    await createOrg(owner, { name: 'Globex' }),
  ]
  const invitee = await signInPage(page, 'Ivy Invitee')
  await invite(owner, acme, invitee.email, 'staff')
  await invite(owner, globex, invitee.email, 'staff')
  const shot = screenshots(page)
  const accept = page.getByRole('button', { name: 'Accept' })

  await gotoHydrated(page, '/')
  await accept.first().press('Enter')
  await expect(accept).toHaveCount(1)
  await expect(heading(page, 'Your invitations')).toBeFocused()
  await shot('one-left')

  await expect(accept).toBeEnabled()
  await accept.press('Enter')
  await expect(accept).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await shot('none-left')
})

test('an owner who reloads an Event after a refused save or publish is on its main heading', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await renameEvent(owner, org, slug, 'Tech Summit by Ada')
  await button(page, 'Save').click()
  await button(page, 'Reload').press('Enter')
  await expect(page.getByLabel('Title')).toHaveValue('Tech Summit by Ada')
  await expect(heading(page, 'Tech Summit by Ada')).toBeFocused()
  await shot('reloaded-after-save')

  await renameEvent(owner, org, slug, 'Tech Summit by Bo')
  await button(page, 'Publish').click()
  await button(page, 'Reload').press('Enter')
  await expect(page.getByLabel('Title')).toHaveValue('Tech Summit by Bo')
  await expect(heading(page, 'Tech Summit by Bo')).toBeFocused()
  await shot('reloaded-after-publish')
})

test('a Person keeps the focus on Save after saving their Profile', async ({ page }) => {
  await signInPage(page, 'Grace Hopper')
  const shot = screenshots(page)

  await gotoHydrated(page, '/profile')
  await page.getByLabel('Headline').fill('Rear admiral')
  await button(page, 'Save').press('Enter')
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await expect(button(page, 'Save')).toBeEnabled()
  await expect(button(page, 'Save')).toBeFocused()
  await expect(page.getByLabel('Headline')).toHaveValue('Rear admiral')
  await shot('saved')
})

test('staff who hold Enter on Check in check the attendee in once', async ({ page, request }) => {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  const shot = screenshots(page)
  const checkIns = countRequests(page, 'event/checkIn')
  const undos = countRequests(page, 'event/undoCheckIn')
  const undo = button(page, "Undo Ada Attendee's check-in")

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await button(page, 'Check in Ada Attendee').focus()
  await page.keyboard.down('Enter')
  await expect(undo).toBeEnabled()
  await keepHolding(page)
  await page.keyboard.up('Enter')
  await expect(undo).toBeEnabled()
  await expect(undo).toBeFocused()
  expect(checkIns.count).toBe(1)
  expect(undos.count).toBe(0)
  await shot('checked-in')
})

test('an owner who holds Enter on the Event form sends one save, and adds lines to the Description', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const saves = countRequests(page, 'event/update')
  const save = button(page, 'Save')
  const description = page.getByLabel('Description')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await description.fill('Talks')
  await page.keyboard.down('Enter')
  await keepHolding(page)
  await page.keyboard.up('Enter')
  await expect(description).toHaveValue(`Talks${'\n'.repeat(6)}`)
  expect(saves.count).toBe(0)
  await shot('lines-added')

  for (const [index, held] of [save, page.getByLabel('Title')].entries()) {
    await held.focus()
    const saved = page.waitForResponse('**/api/rpc/event/update')
    await page.keyboard.down('Enter')
    await saved
    await expect(save).toBeEnabled()
    await keepHolding(page)
    await page.keyboard.up('Enter')
    await expect(save).toBeEnabled()
    await expect(held).toBeFocused()
    expect(saves.count).toBe(index + 1)
  }
  await shot('saved')
})

test('an owner who holds Enter on Save in a Performer’s dialog saves once and stays out of it', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPerformer(owner, org, slug, { name: 'Ada Lovelace' })
  const shot = screenshots(page)
  const saves = countRequests(page, 'event/updatePerformer')
  const dialog = page.getByRole('dialog')
  const edit = button(page, 'Edit Ada Lovelace')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await edit.click()
  await dialog.getByLabel('Headline').fill('Countess')
  await button(page, 'Save person').focus()
  await page.keyboard.down('Enter')
  await expect(edit).toBeFocused()
  await keepHolding(page)
  await page.keyboard.up('Enter')
  await expect(edit).toBeFocused()
  await expect(dialog).toHaveCount(0)
  expect(saves.count).toBe(1)
  await shot('saved')
})

for (const key of ['Enter', 'Space']) {
  test(`an owner who holds ${key} opens an attendee’s menu, then its confirm dialog, and no further`, async ({
    page,
    request,
  }) => {
    const owner = await signInPage(page, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, { title: 'Tech Summit' })
    await publishEvent(owner, org, slug)
    await register(await signedInPerson(request, 'Ada Attendee'), slug)
    const shot = screenshots(page)
    const first = page.getByRole('menuitem', { name: 'Edit details' })
    const dialog = page.getByRole('alertdialog')

    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
    await menuOf(page, 'Ada Attendee').focus()
    await page.keyboard.down(key)
    await expect(first).toBeFocused()
    await keepHolding(page, key)
    await page.keyboard.up(key)
    await expect(first).toBeFocused()
    await shot('menu')

    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitem', { name: 'Cancel registration' })).toBeFocused()
    await page.keyboard.down(key)
    await expect(dialog.locator(':focus')).toBeVisible()
    await keepHolding(page, key)
    await page.keyboard.up(key)
    // Closing, it would still be on the page.
    await expect(dialog).toHaveAttribute('data-state', 'open')
    await expect(dialog.locator(':focus')).toBeVisible()
    await shot('confirm')
  })
}

test('an owner who holds Escape in the photo crop stays in the Performer’s dialog', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPerformer(owner, org, slug, { name: 'Ada Lovelace' })
  const performer = page.getByRole('dialog', { name: /^Edit / })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await button(page, 'Edit Ada Lovelace').press('Enter')
  await performer.getByLabel('Headline').fill('Countess')
  await pick(pickerOf(page, 'Photo'), 'Add', 'ada.png', await quadrants(page))
  await expect(cropper(page)).toContainText('100%')
  await page.keyboard.down('Escape')
  await expect(cropper(page)).toHaveCount(0)
  await keepHolding(page, 'Escape')
  await page.keyboard.up('Escape')
  await expect(performer).toHaveAttribute('data-state', 'open')
  await expect(performer.getByLabel('Headline')).toHaveValue('Countess')
})

test('an owner who publishes an Event, or moves it to Draft, is on its title', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const title = heading(page, 'Tech Summit')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await button(page, 'Publish').press('Enter')
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  await expect(title).toBeFocused()
  await shot('published')

  await menuOf(page, 'Tech Summit').press('Enter')
  await page.getByRole('menuitem', { name: 'Move to Draft' }).press('Enter')
  await expect(button(page, 'Publish')).toBeVisible()
  await expect(title).toBeFocused()
  await shot('draft')
  // Tab goes on from there.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Preview' })).toBeFocused()
})

test('an owner who removes a Performer, or deletes a Ticket Type or a Session, stays in its section', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPerformer(owner, org, slug, { name: 'Ada Lovelace' })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
  for (const [title, startsAt, endsAt] of [
    ['Keynote', '10:00', '11:00'],
    ['Lunch', '12:30', '13:30'],
  ] as const)
    await addSession(owner, org, slug, { title, day: 1, startsAt, endsAt })
  const shot = screenshots(page)
  const dialog = page.getByRole('alertdialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await button(page, 'Remove Ada Lovelace').press('Enter')
  await dialog.getByRole('button', { name: 'Remove' }).press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(button(page, 'Remove Ada Lovelace')).toHaveCount(0)
  await expect(heading(page, 'Line-up')).toBeFocused()
  await shot('performer-removed')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/tickets`)
  await menuOf(page, 'VIP').press('Enter')
  await page.getByRole('menuitem', { name: 'Delete' }).press('Enter')
  await dialog.getByRole('button', { name: 'Delete' }).press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(menuOf(page, 'VIP')).toHaveCount(0)
  await expect(heading(page, 'Ticket types')).toBeFocused()
  await shot('ticket-type-deleted')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/agenda`)
  await button(page, 'Delete Lunch').press('Enter')
  await dialog.getByRole('button', { name: 'Delete' }).press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(button(page, 'Delete Lunch')).toHaveCount(0)
  // The day of the Session, which still has another.
  await expect(page.getByRole('heading', { level: 3 })).toBeFocused()
  await shot('session-deleted')

  // The day goes with its last Session, so the closest heading left is the section's.
  await button(page, 'Delete Keynote').press('Enter')
  await dialog.getByRole('button', { name: 'Delete' }).press('Enter')
  await expect(button(page, 'Delete Keynote')).toHaveCount(0)
  await expect(heading(page, 'Agenda')).toBeFocused()
  await shot('last-session-deleted')
})

test('staff stay on Attendees after the last page, and after a ticket cancelled meanwhile', async ({
  page,
  request,
}) => {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  for (const name of ['Bo Buyer', 'Cy Buyer'])
    await register(await signedInPerson(request, name), slug, 10)
  const ada = await signedInPerson(request, 'Ada Attendee')
  await register(ada, slug)
  const shot = screenshots(page)
  const loadMore = button(page, 'Load more')
  const title = heading(page, 'Attendees')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await loadMore.press('Enter')
  await expect(loadMore).toHaveCount(0)
  await expect(title).toBeFocused()
  await shot('last-page')

  const checkIn = button(page, 'Check in Ada Attendee')
  await expect(checkIn).toBeVisible()
  await cancelTicket(ada, slug)
  await checkIn.press('Enter')
  await expect(checkIn).toHaveCount(0)
  await expect(title).toBeFocused()
  await shot('check-in-refused')
})

test('an owner who cancels a registration stays on Attendees', async ({ page, request }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  const shot = screenshots(page)
  const dialog = page.getByRole('alertdialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await menuOf(page, 'Ada Attendee').press('Enter')
  await page.getByRole('menuitem', { name: 'Cancel registration' }).press('Enter')
  await dialog.getByRole('button', { name: 'Cancel registration' }).press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(menuOf(page, 'Ada Attendee')).toHaveCount(0)
  await expect(heading(page, 'Attendees')).toBeFocused()
  await shot('cancelled')
})

test('a Person who removes their photo is on its empty place, and stays in a field they save with Enter', async ({
  page,
}) => {
  const person = await signInPage(page, 'Grace Hopper')
  await person.upload('profile/setPhoto', {}, images.png)
  const shot = screenshots(page)
  const remove = removeOf(pickerOf(page, 'Photo'))
  const headline = page.getByLabel('Headline')
  const company = page.getByLabel('Company')
  const saved = page.getByText('Profile saved.')

  await gotoHydrated(page, '/profile')
  await remove.press('Enter')
  await expect(remove).toHaveCount(0)
  await expect(placeOf(pickerOf(page, 'Photo'), 'Add')).toBeFocused()
  await shot('photo-removed')

  await headline.fill('  Rear admiral ')
  const save = await holdRequest(page, '**/api/rpc/profile/update')
  await headline.press('Enter')
  await expect(button(page, 'Saving…')).toBeVisible()
  // What is typed during the save stays.
  await company.fill('US Navy')
  await headline.focus()
  save()
  await expect(saved).toBeVisible()
  await expect(headline).toBeFocused()
  await expect(headline).toHaveValue('Rear admiral')
  await expect(company).toHaveValue('US Navy')
  await shot('saved')

  await headline.press('Enter')
  await expect(saved).toHaveCount(0)
  await expect(saved).toBeVisible()
  await reloadHydrated(page)
  await expect(company).toHaveValue('US Navy')
})

test('an owner who invites with Enter stays in the emptied Email field', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)
  const email = page.getByLabel('Email')
  const role = page.getByLabel('Role', { exact: true })

  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  for (const address of [newEmail(), newEmail()]) {
    await role.selectOption('admin')
    await email.fill(address)
    await email.press('Enter')
    await expect(page.getByText(`Invitation sent to ${address}.`)).toBeVisible()
    await expect(email).toHaveValue('')
    await expect(role).toHaveValue('staff')
    await expect(email).toBeFocused()
  }
  await shot('invited')

  // A refused address is forgotten with it, and one typed meanwhile stays.
  await email.pressSequentially('ada@')
  await email.press('Enter')
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await email.fill(newEmail())
  await email.press('Enter')
  await expect(email).toHaveValue('')
  await email.pressSequentially('b')
  await expect(email).not.toHaveAttribute('aria-invalid')

  await email.fill(newEmail())
  const send = await holdRequest(page, '**/api/auth/organization/invite-member')
  await email.press('Enter')
  await expect(button(page, 'Sending…')).toBeVisible()
  const next = newEmail()
  await email.fill(next)
  send()
  await expect(button(page, 'Send invitation')).toBeVisible()
  await expect(email).toHaveValue(next)
})

test('a Person who registers for free is on the Tickets heading', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await button(page, 'Register').press('Enter')
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await expect(button(page, 'Choose your tickets')).toBeDisabled()
  await expect(heading(page, 'Tickets')).toBeFocused()
  await shot('registered')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'View your tickets' })).toBeFocused()
  await oneMore(page, 'General admission').press('Enter')
  await expect(oneMore(page, 'General admission')).toBeFocused()
})

test('a Buyer keeps the focus in a named ticket’s field while it is sent, and after a refusal', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit', namedTickets: true })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  const name = page.getByLabel('Name')

  await gotoHydrated(page, `/events/${slug}`)
  await button(page, 'Continue · Free').press('Enter')
  const fail = await holdFailure(page, 'event/register')
  await name.press('Enter')
  await expect(name).toHaveAttribute('readonly')
  await expect(name).toBeFocused()
  fail()
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(name).toBeFocused()
  await expect(name).toBeEditable()
  await shot('refused')

  await name.press('Enter')
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await expect(heading(page, 'Tickets')).toBeFocused()
  await shot('registered')
})

test('a Buyer who edits, then cancels, a ticket on My tickets keeps their place', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit', namedTickets: true })
  const buyer = await signInPage(page, 'Ada King')
  await register(buyer, slug, [
    { name: 'Ada King', email: buyer.email },
    { name: 'Grace Hopper', email: newEmail() },
  ])
  const shot = screenshots(page)
  const edit = button(page, 'Edit the details of this General admission ticket')
  const cancel = page.getByRole('button', { name: /^Cancel this .*\(Grace/ })
  const name = page.getByLabel('Name')
  const dialog = page.getByRole('alertdialog')
  const title = heading(page, 'Tickets')

  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await edit.press('Enter')
  await expect(title).toBeFocused()
  await name.fill('Grace B. Hopper')
  const fail = await holdFailure(page, 'event/editTicket')
  await name.press('Enter')
  await expect(name).toHaveAttribute('readonly')
  await expect(name).toBeFocused()
  fail()
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(name).toBeFocused()
  await shot('save-failed')
  await name.press('Enter')
  await expect(name).toHaveCount(0)
  await expect(title).toBeFocused()
  await shot('saved')

  await cancel.press('Enter')
  await dialog.getByRole('button', { name: 'Cancel ticket' }).press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(cancel).toHaveCount(0)
  await expect(title).toBeFocused()
  await shot('cancelled')
})

test('a Person who follows a link by keyboard is on the new page’s heading', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)

  await gotoHydrated(page, '/')
  await page.getByRole('link', { name: 'Create an organization' }).press('Enter')
  await expect(page).toHaveURL('/new')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await shot('new-org')

  // A link that stays keeps the focus.
  await gotoHydrated(page, `/orgs/${org.slug}`)
  const members = page.getByRole('link', { name: 'Members', exact: true })
  await members.press('Enter')
  await expect(heading(page, 'Members')).toBeVisible()
  await expect(members).toBeFocused()
})

test('a Person who pressed the page’s background isn’t moved when the last control they used goes', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const invitee = await signInPage(page, 'Ivy Invitee')
  await invite(owner, org, invitee.email, 'staff')
  const accept = page.getByRole('button', { name: 'Accept' })

  await gotoHydrated(page, '/')
  const answer = await holdRequest(page, '**/api/auth/organization/accept-invitation')
  await accept.press('Enter')
  await expect(accept).toBeDisabled()
  await expect(accept).toBeFocused()
  await page.mouse.click(5, 400)
  await expect(page.locator('body')).toBeFocused()
  answer()
  await expect(accept).toHaveCount(0)
  // Two frames, longer than the rule waits.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
  await expect(page.locator('body')).toBeFocused()
})

test('a phone Buyer who closes the tickets of an Event that sold out is on a heading', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit', capacity: 1 })
  await signInPage(page, 'Ada Attendee')
  await page.setViewportSize({ width: 390, height: 844 })
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await button(page, 'Get ticket').press('Enter')
  await register(await signedInPerson(request, 'Bo Buyer'), slug)
  await panel(page).getByRole('button', { name: 'Register' }).press('Enter')
  await expect(page.getByRole('alert')).toBeVisible()
  await button(page, 'Close').press('Enter')
  await expect(page.locator('[data-slot=ticket-bar] button')).toBeDisabled()
  await expect(page.locator(':focus')).toHaveRole('heading')
  await shot('closed')
})

test('a Person who zooms in while in the tickets, which hides them, is on a heading', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await signInPage(page, 'Ada Attendee')

  await gotoHydrated(page, `/events/${slug}`)
  await button(page, 'Register').focus()
  await page.setViewportSize({ width: 640, height: 400 })
  await expect(button(page, 'Get ticket')).toBeVisible()
  await expect(heading(page, 'Tech Summit')).toBeFocused()
})

test('a Person who pressed Tab before the page was ready keeps their place too', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await signInPage(page, 'Ada Attendee')
  const load = await holdRequest(page, '**/*.js', Number.POSITIVE_INFINITY)

  await page.goto(`/events/${slug}`, { waitUntil: 'commit' })
  await button(page, 'Register').focus()
  load()
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  await page.keyboard.press('Enter')
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await expect(heading(page, 'Tickets')).toBeFocused()
})
