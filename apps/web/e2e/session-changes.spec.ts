import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  type ApiPerson,
  addSession,
  arrangePendingCheckout,
  createEvent,
  createOrg,
  publishEvent,
  register,
  showAgenda,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo, messagesTo, openEmailTo, ticketsLink } from './mailpit'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const agenda = [
  { title: 'Pricing workshop', day: 1, startsAt: '10:00', endsAt: '11:30', room: 'Room 2' },
  { title: 'Interviews', day: 1, startsAt: '12:00', endsAt: '13:00' },
  { title: 'Closing talk', day: 1, startsAt: '16:00', endsAt: '17:00' },
]

/** A Published Event that shows its agenda, whose tickets are for two of its Sessions. */
async function eventWithPicks(owner: ApiPerson) {
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    admits: { kind: 'sessions', count: 2 },
  })
  await publishEvent(owner, org, slug)
  const sessions = []
  for (const session of agenda) sessions.push(await addSession(owner, org, slug, session))
  await showAgenda(owner, org, slug)
  return { org, slug, sessions, page: `/orgs/${org.slug}/events/${slug}/agenda` }
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const editor = (page: Page) => page.getByRole('dialog')
const confirm = (page: Page) => page.getByRole('alertdialog')

/** Ada, whose ticket is for the first two Sessions. */
async function holder(request: APIRequestContext, slug: string) {
  const ada = await signedInPerson(request, 'Ada King')
  await register(ada, slug)
  return ada
}

test('an owner who moves a Session sees how many chose it, and they are emailed both times', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const event = await eventWithPicks(owner)
  const ada = await holder(request, event.slug)
  const shot = screenshots(page)

  await gotoHydrated(page, event.page)
  await button(page, 'Edit Pricing workshop').click()
  await editor(page).getByLabel('Starts').fill('14:00')
  await editor(page).getByLabel('Ends').fill('15:30')
  await button(page, 'Save Session').click()
  await expect(confirm(page)).toContainText('1 chose this Session. They keep their place.')
  await expect(confirm(page).getByLabel('Email them about the new time')).toBeChecked()
  await shot('move')

  // What was typed is still there to go on with.
  await button(page, 'Back to editing').click()
  await expect(confirm(page)).toHaveCount(0)
  await expect(editor(page).getByLabel('Starts')).toHaveValue('14:00')
  await expect(button(page, 'Save Session')).toBeFocused()
  await button(page, 'Save Session').click()
  await confirm(page).getByRole('button', { name: 'Save Session' }).click()
  await expect(editor(page)).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: 'Pricing workshop' })).toContainText(
    '2:00',
  )
  await shot('moved')

  await openEmailTo(page, ada.email, 'New time for Pricing workshop')
  await expect(page.getByText(/20 May 2099, 14:00/).last()).toBeVisible()
  await expect(page.getByText(/Was: .*20 May 2099, 10:00/).last()).toBeVisible()
  await shot('moved-email')
})

test('an owner moves a Session without emailing anyone, and isn’t asked when nobody chose it', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const event = await eventWithPicks(owner)
  const ada = await holder(request, event.slug)
  const shot = screenshots(page)

  await gotoHydrated(page, event.page)
  await button(page, 'Edit Closing talk').click()
  await editor(page).getByLabel('Starts').fill('15:00')
  await button(page, 'Save Session').click()
  await expect(editor(page)).toHaveCount(0)

  await button(page, 'Edit Pricing workshop').click()
  await editor(page).getByLabel('Room').fill('Hall A')
  await button(page, 'Save Session').click()
  await expect(editor(page)).toHaveCount(0)

  await button(page, 'Edit Pricing workshop').click()
  await editor(page).getByLabel('Starts').fill('09:30')
  await button(page, 'Save Session').click()
  await confirm(page).getByLabel('Email them about the new time').uncheck()
  await shot('unticked')
  await confirm(page).getByRole('button', { name: 'Save Session' }).click()
  await expect(editor(page)).toHaveCount(0)
  // The save answers only once its emails are sent.
  expect(await messagesTo(ada.email, 'New time for')).toEqual([])
})

test('an owner who deletes a Session is told that those who chose it are emailed', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const event = await eventWithPicks(owner)
  const ada = await holder(request, event.slug)
  const shot = screenshots(page)

  await gotoHydrated(page, event.page)
  await button(page, 'Delete Closing talk').click()
  await expect(confirm(page)).toContainText("This can't be undone.")
  await expect(confirm(page)).not.toContainText('chose this Session')
  await button(page, 'Keep it').click()

  await button(page, 'Delete Pricing workshop').click()
  await expect(confirm(page)).toContainText('1 chose this Session.')
  await expect(confirm(page)).toContainText("This can't be undone.")
  await shot('delete')
  await confirm(page).getByRole('button', { name: 'Delete' }).click()
  await expect(confirm(page)).toHaveCount(0)
  await expect(page.getByText('Pricing workshop')).toHaveCount(0)

  await openEmailTo(page, ada.email, 'Pricing workshop at Tech Summit is off')
  await expect(page.getByRole('link', { name: 'Choose another Session' })).toBeVisible()
  await shot('deleted-email')
})

test('a holder whose Session was deleted picks one more from the email', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug, sessions } = await eventWithPicks(owner)
  const ada = await signInPage(page, 'Ada King')
  await register(ada, slug)
  const shot = screenshots(page)
  const [pricing] = sessions
  await owner.rpc('event/deleteSession', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    sessionId: pricing?.id,
    version: pricing?.version,
  })

  const { Text } = await emailTo(ada.email, 'is off')
  const link = new URL(Text.match(ticketsLink)?.[0] ?? '')
  await gotoHydrated(page, link.pathname + link.search)
  await shot('my-tickets')
  await page.getByRole('button', { name: /^Change Sessions/ }).click()
  await expect(editor(page)).toContainText('This ticket can have 1 more Session.')
  await shot('one-more')
  await editor(page)
    .getByRole('checkbox', { name: /Closing talk/ })
    .click()
  await button(page, 'Save Sessions').click()
  await expect(editor(page)).toHaveCount(0)
  await expect(page.getByRole('main')).toContainText('Closing talk')
  await shot('picked')
})

test('a Buyer who is still paying is told when a Session they chose moves or is deleted', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const { org, slug, sessions } = await eventWithPicks(owner)
  const ada = await signInPage(page, 'Ada King')
  await arrangePendingCheckout(ada, slug, 2000)
  const shot = screenshots(page)
  const [pricing] = sessions
  const target = { orgSlug: org.slug, code: shortCodeOf(slug), sessionId: pricing?.id }
  const unpaid = page.getByRole('paragraph').filter({ hasText: "Your order hasn't been paid yet" })

  const moved = await owner.rpc<{ version: number }>('event/updateSession', {
    ...target,
    version: pricing?.version,
    session: { ...agenda[0], startsAt: '14:00', endsAt: '15:30' },
  })
  await openEmailTo(page, ada.email, 'New time for Pricing workshop')
  await expect(unpaid).toBeVisible()
  await expect(page.getByText(/Was: .*20 May 2099, 10:00/).last()).toBeVisible()
  await expect(page.getByRole('link')).toHaveText([/@/])
  await shot('moved-unpaid')

  await owner.rpc('event/deleteSession', { ...target, version: moved.version })
  await openEmailTo(page, ada.email, 'Pricing workshop at Tech Summit is off')
  await expect(unpaid).toBeVisible()
  await expect(page.getByRole('link')).toHaveText([/@/])
  await shot('deleted-unpaid')
})
