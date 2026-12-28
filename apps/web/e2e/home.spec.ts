import type { APIRequestContext, Page } from '@playwright/test'
import {
  type ApiPerson,
  addMember,
  createEvent,
  createOrg,
  invite,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { focusIsVisible, layoutShots, mainButtonIs } from './layout'
import { preloadInApp } from './router'
import { gotoHydrated, reloadHydrated } from './session'
import { screenshots } from './shots'

const on = (day: string) => ({ startsAt: `${day}T21:00`, endsAt: `${day}T23:00` })

/** `person` has a ticket for each Event of another Org. */
async function hasTickets(
  request: APIRequestContext,
  person: ApiPerson,
  events: Omit<Parameters<typeof createEvent>[2], 'capacity'>[],
) {
  const organizer = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(organizer, { name: 'Sabor Social' })
  const slugs: string[] = []
  for (const event of events) {
    const slug = await createEvent(organizer, org, event)
    await publishEvent(organizer, org, slug)
    await register(person, slug)
    slugs.push(slug)
  }
  return slugs
}

const section = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name })
const runs = (page: Page) => section(page, 'Events you run')
const newOrg = (page: Page) =>
  page.getByRole('main').getByRole('link', { name: 'Create an organization' })

test('someone who attends and organizes sees their invitation, next ticket, Events and other tickets', async ({
  page,
  request,
}) => {
  const ana = await signInPage(page, 'Ana Kovač')
  const [noche] = await hasTickets(request, ana, [
    {
      title: 'Noche de Salsa',
      look: 'gold',
      ...on('2099-02-13'),
      timeZone: 'Europe/Amsterdam',
      location: { kind: 'in_person', venueName: 'Westerunie', address: 'Klönneplein 4, Amsterdam' },
    },
    { title: 'Night of the short talk', look: 'ember', ...on('2099-02-18') },
    { title: 'Spring supper club', look: 'frost', ...on('2099-03-06') },
  ])
  const org = await createOrg(ana, { name: 'Studio Noord' })
  const limited = await createEvent(ana, org, {
    title: 'Design systems in practice',
    look: 'violet',
    capacity: 4,
    ...on('2099-01-28'),
  })
  const open = await createEvent(ana, org, { title: 'Frontend North', ...on('2099-03-19') })
  await createEvent(ana, org, { title: 'Summer meetup', look: 'frost', ...on('2099-07-01') })
  const guest = await signedInPerson(request, 'Grace Guest')
  for (const [slug, tickets] of [
    [limited, 3],
    [open, 2],
  ] as const) {
    await publishEvent(ana, org, slug)
    await register(guest, slug, tickets)
  }
  const halden = await signedInPerson(request, 'Hal Halden')
  await invite(halden, await createOrg(halden, { name: 'Halden Labs' }), ana.email, 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, '/')
  await expect(page.getByText('Halden Labs invited you as staff.')).toBeVisible()
  const front = section(page, 'Noche de Salsa')
  await expect(front).toContainText('Westerunie, Klönneplein 4, Amsterdam')
  await expect(front).toContainText(/Feb 13, 2099, 9:00 PM GMT\+1/)
  await expect(front.getByRole('radio')).toHaveCount(3)
  await expect(front.getByRole('link', { name: 'Event page' })).toHaveAttribute(
    'href',
    `/events/${noche}`,
  )
  await expect(runs(page).getByRole('listitem')).toHaveText([
    /Design systems in practice.*28 January 2099 · Studio Noord.*3 of 4 taken/,
    /Frontend North.*19 March 2099 · Studio Noord.*2 taken/,
    /Summer meetup.*1 July 2099 · Studio Noord.*Draft/,
  ])
  await expect(runs(page).locator('[data-slot=capacity-bar]')).toHaveCount(1)
  await expect(section(page, 'More tickets').getByRole('listitem')).toHaveText([
    /Night of the short talk.*18 February 2099/,
    /Spring supper club.*6 March 2099/,
  ])
  await layoutShots(page, shot, 'home')
  await focusIsVisible(page)

  await page.setViewportSize({ width: 1280, height: 844 })
  await front.getByRole('link', { name: 'Show QR code' }).click()
  await expect(page).toHaveURL(`/my-tickets?event=${noche}`)
  await expect(page.getByRole('heading', { name: 'Noche de Salsa' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show QR code', exact: true })).toBeEnabled()
  await shot('qr-code-in-my-tickets')
})

test('someone who only attends sees no Events you run, and brings another ticket to the front', async ({
  page,
  request,
}) => {
  const [, webinar] = await hasTickets(request, await signInPage(page, 'Ana Kovač'), [
    { title: 'Noche de Salsa', ...on('2099-02-13') },
    {
      title: 'Webinar',
      ...on('2099-02-18'),
      location: { kind: 'online', url: 'https://meet.example.com/webinar' },
    },
  ])
  const shot = screenshots(page)

  await gotoHydrated(page, '/')
  await expect(section(page, 'Noche de Salsa')).toBeVisible()
  await expect(runs(page)).toHaveCount(0)
  await mainButtonIs(page, 'Show QR code')
  await expect(newOrg(page)).toHaveAttribute('href', '/new')
  await shot('attends')

  await page.getByRole('radio', { name: /^Noche de Salsa/ }).press('ArrowRight')
  const front = section(page, 'Webinar')
  await expect(front).toContainText('Online')
  await expect(section(page, 'More tickets').getByRole('listitem')).toHaveText([/Noche de Salsa/])
  // An online Event has no QR code.
  await expect(front.getByRole('link', { name: 'See tickets' })).toHaveAttribute(
    'href',
    `/my-tickets?event=${webinar}`,
  )
  await shot('other-ticket-in-front')
})

test('an owner of two Orgs without a ticket sees their Events first and picks an Org for a new one', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const noord = await createOrg(owner, { name: 'Studio Noord' })
  const west = await createOrg(owner, { name: 'Studio West' })
  await createEvent(owner, noord, { title: 'Frontend North' })
  const shot = screenshots(page)

  await gotoHydrated(page, '/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Events you run')
  await expect(page.locator('main [data-slot=ticket]')).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('link', { name: 'See all' })).toHaveCount(0)
  // Studio West has no Event to lead there.
  await expect(
    runs(page).getByRole('navigation').getByRole('link', { name: 'Studio West' }),
  ).toHaveAttribute('href', `/orgs/${west.slug}`)
  await layoutShots(page, shot, 'organizes')

  await runs(page).getByRole('button', { name: 'New Event' }).click()
  const picker = page.getByRole('dialog', { name: 'New Event in' })
  await expect(picker.getByRole('link')).toHaveText(['Studio Noord', 'Studio West'])
  await shot('pick-org')
  await picker.getByRole('link', { name: 'Studio West' }).click()
  await expect(page).toHaveURL(`/orgs/${west.slug}/events/new`)
  await expect(page.getByRole('heading', { name: 'New Event' })).toBeVisible()
})

test('an admin starts a new Event only in the Org they manage, and staff in none', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const noord = await createOrg(owner, { name: 'Studio Noord' })
  const west = await createOrg(owner, { name: 'Studio West' })
  await createEvent(owner, noord, { title: 'Frontend North' })
  const member = await signInPage(page, 'Stacy Staff')
  await addMember(owner, noord, member, 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, '/')
  await expect(runs(page).getByRole('listitem')).toHaveText([/Frontend North.*Draft/])
  await expect(runs(page).getByText('New Event')).toHaveCount(0)
  await shot('staff')

  await addMember(owner, west, member, 'admin')
  await reloadHydrated(page)
  await expect(runs(page).getByRole('link', { name: 'New Event' })).toHaveAttribute(
    'href',
    `/orgs/${west.slug}/events/new`,
  )
  await shot('admin-of-one')
})

test('an invited Person declines, then accepts another invitation, without leaving home', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const [acme, globex] = [
    await createOrg(owner, { name: 'Acme' }),
    await createOrg(owner, { name: 'Globex' }),
  ]
  await createEvent(owner, globex, { title: 'Globex Summit' })
  const { email } = await signInPage(page, 'Ivy Invitee')
  await invite(owner, acme, email, 'staff')
  await invite(owner, globex, email, 'staff')
  const invitation = (org: string) =>
    section(page, 'Your invitations').getByRole('listitem').filter({ hasText: org })
  const shot = screenshots(page)

  await gotoHydrated(page, '/')
  await shot('invited-twice')
  await invitation('Acme').getByRole('button', { name: 'Decline' }).click()
  await expect(invitation('Acme')).toHaveCount(0)
  await expect(runs(page)).toHaveCount(0)
  await invitation('Globex').getByRole('button', { name: 'Accept' }).click()
  await expect(runs(page).getByRole('listitem')).toHaveText([/Globex Summit/])
  await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(0)
  await expect(page).toHaveURL('/')
  await shot('accepted')
})

test('a Person with no ticket and no Org is told their tickets will show here', async ({
  page,
}) => {
  await signInPage(page, 'Ada Lovelace')
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your tickets will show here')
  await expect(newOrg(page)).toHaveAttribute('href', '/new')
  await expect(page.locator('main section')).toHaveCount(0)
  await layoutShots(page, shot, 'welcome')
})

test('the server sends the sign-up content to a signed-out visitor', async ({ request }) => {
  const html = await (await request.get('/')).text()
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'))
  expect(main).toContain('href="/sign-up"')
})

/** A Published Event with named tickets, and a way to name `email` on one. */
async function namedTicket(request: APIRequestContext, email: string) {
  const buyer = await signedInPerson(request, 'Bo Buyer')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  return () => register(buyer, slug, [{ name: 'Grace Hopper', email }])
}

test('a hover over a link to home claims no ticket, and going there does', async ({
  page,
  request,
}) => {
  const { email } = await signInPage(page, 'Grace Hopper')
  await (await namedTicket(request, email))()
  const shot = screenshots(page)
  await gotoHydrated(page, '/profile')
  const reads: string[] = []
  page.on('request', (sent) => {
    if (sent.url().includes('/event/listPersonal')) reads.push(sent.url())
  })

  await preloadInApp(page, '/')
  expect(reads).toEqual([])
  await page.getByRole('link', { name: 'Back to home' }).click()
  await expect(section(page, 'Tech Summit')).toBeVisible()
  await shot('claimed')
})

test('a ticket claimed on returning to home comes to the front, however late the list answers', async ({
  page,
  request,
}) => {
  const { email } = await signInPage(page, 'Grace Hopper')
  const name = await namedTicket(request, email)
  const shot = screenshots(page)
  await page.clock.install()
  await gotoHydrated(page, '/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your tickets will show here')
  await name()

  const nextRead = page.waitForResponse('**/event/nextTicket*')
  await page.route('**/event/listPersonal*', async (route) => {
    await nextRead
    await route.continue()
  })
  await page.clock.fastForward(31_000)
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect(section(page, 'Tech Summit')).toBeVisible()
  await expect(section(page, 'My tickets')).toHaveCount(0)
  await shot('in-front')
})
