import type { Page } from '@playwright/test'
import {
  addMember,
  addSpeaker,
  checkIn as checkInTicket,
  createEvent,
  createOrg,
  invite,
  publishEvent,
  register,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { menuOf } from './menu'
import { gotoHydrated, holdRequest } from './session'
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

/** The keyboard's repeats while Enter stays down, after `keyboard.down('Enter')`. */
async function keepHoldingEnter(page: Page) {
  // Playwright sends each `down` of a key that is already down as a repeat.
  for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down('Enter')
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

test('an owner keeps the focus on Save in a Speaker’s dialog when the save fails', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await button(page, 'Edit Ada Lovelace').click()
  await dialog.getByLabel('Headline').fill('Countess')
  await button(page, 'Save Speaker').focus()
  const fail = await holdFailure(page, 'event/updateSpeaker')
  await page.keyboard.press('Enter')
  await expect(button(page, 'Saving…')).toBeFocused()
  // Close waits for the save too.
  await button(page, 'Close').press('Enter')
  await expect(dialog).toBeVisible()
  await button(page, 'Saving…').focus()
  fail()
  await expect(dialog.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(button(page, 'Save Speaker')).toBeEnabled()
  await expect(button(page, 'Save Speaker')).toBeFocused()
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
  await keepHoldingEnter(page)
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
  await keepHoldingEnter(page)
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
    await keepHoldingEnter(page)
    await page.keyboard.up('Enter')
    await expect(save).toBeEnabled()
    await expect(held).toBeFocused()
    expect(saves.count).toBe(index + 1)
  }
  await shot('saved')
})

test('an owner who holds Enter on Save in a Speaker’s dialog saves once and stays out of it', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  const shot = screenshots(page)
  const saves = countRequests(page, 'event/updateSpeaker')
  const dialog = page.getByRole('dialog')
  const edit = button(page, 'Edit Ada Lovelace')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await edit.click()
  await dialog.getByLabel('Headline').fill('Countess')
  await button(page, 'Save Speaker').focus()
  await page.keyboard.down('Enter')
  await expect(edit).toBeFocused()
  await keepHoldingEnter(page)
  await page.keyboard.up('Enter')
  await expect(edit).toBeFocused()
  await expect(dialog).toHaveCount(0)
  expect(saves.count).toBe(1)
  await shot('saved')
})

test('an owner who holds Enter opens an attendee’s menu, then its confirm dialog, and no further', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  const shot = screenshots(page)
  const item = page.getByRole('menuitem', { name: 'Cancel registration' })
  const dialog = page.getByRole('alertdialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await menuOf(page, 'Ada Attendee').focus()
  await page.keyboard.down('Enter')
  await expect(item).toBeFocused()
  await keepHoldingEnter(page)
  await page.keyboard.up('Enter')
  await expect(item).toBeFocused()
  await shot('menu')

  await page.keyboard.down('Enter')
  await expect(dialog.locator(':focus')).toBeVisible()
  await keepHoldingEnter(page)
  await page.keyboard.up('Enter')
  await expect(dialog.locator(':focus')).toBeVisible()
  await shot('confirm')
})
