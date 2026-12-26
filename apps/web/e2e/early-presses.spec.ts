import type { Page } from '@playwright/test'
import {
  createOrg,
  eventWithFreeTicketTypes,
  invite,
  publishedEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { oneMore, panel, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { screenshots } from './shots'
import { expectChosen, inList, stack } from './stack'

const desktop = { width: 1280, height: 900 }
const phone = { width: 390, height: 844 }

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Opens `url` with its scripts held back until the returned function is called. */
async function openWithoutScripts(page: Page, url: string) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') await released
    await route.fallback()
  })
  await page.goto(url, { waitUntil: 'commit' })
  return async () => {
    await expect(page.locator('html')).not.toHaveAttribute('data-hydrated')
    release()
    await expect(page.locator('html')).toHaveAttribute('data-hydrated')
  }
}

/** Counts the page's requests whose address ends in `path`. */
function countRequests(page: Page, path: string) {
  const sent = { count: 0 }
  page.on('request', (request) => {
    if (request.url().endsWith(path)) sent.count += 1
  })
  return sent
}

test('a Ticket Type pressed in the list, then its plus, before the scripts arrive', async ({
  page,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  const scriptsArrive = await openWithoutScripts(page, `/events/${slug}`)

  await panel(page).getByText('Student', { exact: true }).click()
  // Not a choice that the rest of the page doesn't show.
  await expect(inList(page, 'General admission')).toBeChecked()
  await oneMore(page, 'Student').click()
  await oneMore(page, 'Student').click()
  await shot('pressed')
  await scriptsArrive()
  await expect(quantityOf(page, 'Student')).toHaveText('1')
  await expectChosen(page, 'Student')
  await shot('chosen')

  await panel(page).getByText('General admission', { exact: true }).click()
  await expectChosen(page, 'General admission')
})

test('the last Ticket Type chosen before the scripts arrive stays chosen', async ({
  page,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
  await page.setViewportSize(desktop)
  const scriptsArrive = await openWithoutScripts(page, `/events/${slug}`)

  await panel(page).getByText('Student', { exact: true }).click()
  await panel(page).getByText('VIP', { exact: true }).click()
  await panel(page).getByText('Student', { exact: true }).click()
  await scriptsArrive()
  await expectChosen(page, 'Student')
})

test('a press still held down when the scripts arrive', async ({ page, request }) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
  await page.setViewportSize(desktop)
  const scriptsArrive = await openWithoutScripts(page, `/events/${slug}`)

  await panel(page).getByText('Student', { exact: true }).hover()
  await page.mouse.down()
  await scriptsArrive()
  await page.mouse.up()
  await expectChosen(page, 'Student')
})

test('a Ticket Type pressed at the moment the page comes alive', async ({ page, request }) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
  await page.setViewportSize(desktop)
  const scriptsArrive = await openWithoutScripts(page, `/events/${slug}`)

  await inList(page, 'Student').evaluate((radio: HTMLElement) => {
    new MutationObserver(() => radio.click()).observe(document.documentElement, {
      attributeFilter: ['data-hydrated'],
    })
  })
  await scriptsArrive()
  await expectChosen(page, 'Student')
})

test('arrow keys on the Ticket Types before the scripts arrive', async ({ page, request }) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
  await page.setViewportSize(desktop)
  const scriptsArrive = await openWithoutScripts(page, `/events/${slug}`)

  await inList(page, 'General admission').focus()
  await page.keyboard.press('ArrowDown')
  await scriptsArrive()
  await expectChosen(page, 'VIP')
  await expect(inList(page, 'VIP')).toBeFocused()
})

test('a ticket in the stack, then "Get ticket" on a phone, before the scripts arrive', async ({
  page,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
  const shot = screenshots(page)
  await page.setViewportSize(phone)
  const scriptsArrive = await openWithoutScripts(page, `/events/${slug}`)

  // The edge of the ticket behind on the right.
  const front = await boxOf(stack(page))
  await page.mouse.click(front.x + front.width + 6, front.y + 60)
  await button(page, 'Get ticket').click()
  await shot('pressed')
  await scriptsArrive()
  await expect(page.getByRole('dialog', { name: 'Tickets' })).toBeVisible()
  await expectChosen(page, 'VIP')
  await expect(quantityOf(page, 'VIP')).toHaveText('1')
  await shot('sheet-open')
})

test('Register pressed twice before the scripts arrive registers once', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await signInPage(page, 'Ada Attendee')
  const registers = countRequests(page, '/api/rpc/event/register')
  const scriptsArrive = await openWithoutScripts(page, `/events/${slug}`)

  await button(page, 'Register').click()
  await button(page, 'Register').click()
  await scriptsArrive()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  expect(registers.count).toBe(1)
})

test('Accept pressed twice, then Decline, before the scripts arrive accepts once', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const invitee = await signInPage(page, 'Ivy Invitee')
  const invitation = await invite(owner, org, invitee.email, 'staff')
  const shot = screenshots(page)
  const accepts = countRequests(page, '/organization/accept-invitation')
  const declines = countRequests(page, '/organization/reject-invitation')
  const scriptsArrive = await openWithoutScripts(page, `/invitations/${invitation.id}`)

  await button(page, 'Accept').click()
  await button(page, 'Accept').click()
  await button(page, 'Decline').click()
  await shot('pressed')
  await scriptsArrive()
  await expect(page.getByText('You are staff of this organization.')).toBeVisible()
  expect(accepts.count).toBe(1)
  expect(declines.count).toBe(0)
  await shot('accepted')
})

test('Enter held on Accept on the home page while the scripts arrive accepts once', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const invitee = await signInPage(page, 'Ivy Invitee')
  await invite(owner, org, invitee.email, 'staff')
  const accepts = countRequests(page, '/organization/accept-invitation')
  const scriptsArrive = await openWithoutScripts(page, '/')

  await button(page, 'Accept').focus()
  // Playwright sends each `down` of a key that is already down as a repeat.
  for (let press = 0; press < 3; press++) await page.keyboard.down('Enter')
  await scriptsArrive()
  for (let repeat = 0; repeat < 3; repeat++) await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(button(page, 'Accept')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Acme' })).toBeVisible()
  expect(accepts.count).toBe(1)
})

test('the account menu pressed twice before the scripts arrive opens', async ({ page }) => {
  await signInPage(page, 'Grace Hopper')
  const shot = screenshots(page)
  const menu = page.getByRole('dialog', { name: 'Grace Hopper' })
  const scriptsArrive = await openWithoutScripts(page, '/')

  await button(page, 'Grace Hopper').click()
  await button(page, 'Grace Hopper').click()
  await shot('pressed')
  await scriptsArrive()
  await expect(menu).toBeVisible()
  await shot('open')

  await button(page, 'Grace Hopper').click()
  await expect(menu).toHaveCount(0)
})

test('a link pressed before the scripts arrive opens its page straight away', async ({ page }) => {
  await openWithoutScripts(page, '/')

  await page.getByRole('link', { name: 'Sign in' }).click()
  await page.waitForURL('**/sign-in*', { waitUntil: 'commit' })
})
