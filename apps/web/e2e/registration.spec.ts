import type { APIRequestContext } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import {
  checkIn,
  createEvent,
  createOrg,
  endEvent,
  newEmail,
  publishEvent,
  publishedEvent,
  register,
  signedInPerson,
  signInPage,
  startEvent,
  supportEmail,
} from './arrange'
import { chooseTickets, oneMore, panel, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { fitsViewport, settled } from './layout'
import { codeFor, emailTo, linkInEmailTo, openEmailTo, ticketsLink } from './mailpit'
import { gotoHydrated, setOwnClientIp } from './session'
import { screenshots } from './shots'

const joinLink = 'https://meet.example.com/summit'

/** A Published online Event, Tech Summit, with no limit unless `capacity`. */
function summit(request: APIRequestContext, capacity: number | null = null) {
  return publishedEvent(request, {
    title: 'Tech Summit',
    location: { kind: 'online', url: joinLink },
    capacity,
  })
}

test('a Person registers, gets the confirmation email, cancels and registers again', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const attendee = await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText(joinLink)).toHaveCount(0)
  await shot('not-registered')

  await page.getByRole('button', { name: 'Register' }).click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await expect(page.getByText(joinLink)).toHaveCount(0)
  await expect(page.getByText(supportEmail)).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'View invoice' })).toHaveCount(0)
  await shot('event-link')
  await page.getByRole('link', { name: 'View your tickets' }).click()
  await expect(page.getByText(joinLink)).toBeVisible()
  await expect(page.getByRole('link', { name: supportEmail })).toHaveAttribute(
    'href',
    `mailto:${supportEmail}`,
  )
  await shot('registered')

  const email = await emailTo(attendee.email, "You're going to Tech Summit")
  expect(email.Text).toContain(joinLink)
  expect(email.Text).toContain(supportEmail)
  expect(email.Attachments).toEqual([
    expect.objectContaining({ FileName: `${slug}.ics`, ContentType: 'text/calendar' }),
  ])

  await gotoHydrated(page, '/')
  await expect(page.getByRole('link', { name: 'Tech Summit' })).toBeVisible()
  await shot('home')
  await page.getByRole('link', { name: 'Tech Summit' }).click()

  await page
    .getByRole('button', { name: 'Cancel this General admission ticket (Your ticket)' })
    .click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText("This can't be undone")
  await dialog.getByRole('button', { name: 'Cancel ticket' }).click()
  await expect(page.getByText('Ticket cancelled')).toBeVisible()
  await expect(page.getByText(joinLink)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Tickets' }).getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('link', { name: supportEmail })).toBeVisible()
  await shot('ticket-cancelled')
  await gotoHydrated(page, '/my-tickets')
  await expect(page.getByText('Ticket cancelled')).toBeVisible()
  await shot('cancelled-in-list')
  await page.getByRole('link', { name: 'Tech Summit' }).click()
  await page.getByRole('link', { name: 'View the Event' }).click()
  await expect(page.getByRole('button', { name: 'Register' })).toBeVisible()
  await expect(page.getByText(joinLink)).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'View your tickets' })).toBeVisible()
  await shot('cancelled')

  await page.getByRole('button', { name: 'Register' }).click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await shot('registered-again')
})

test('a visitor sees a full Event as sold out', async ({ page, request }) => {
  const slug = await summit(request, 1)
  const first = await signedInPerson(request, 'First')
  await register(first, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)

  await expect(panel(page).getByRole('button', { name: 'Sold out' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Continue as guest' })).toHaveCount(0)
  await shot('sold-out')
})

test('a signed-in Person sees a full Event as sold out, with nothing to register for', async ({
  page,
  request,
}) => {
  const slug = await summit(request, 1)
  await register(await signedInPerson(request, 'First'), slug)
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)

  await expect(panel(page).getByRole('button', { name: 'Sold out' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Register' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Continue as guest' })).toHaveCount(0)
  await shot('sold-out')
})

test('a Buyer sees the new quantity limit after another Person takes a place', async ({
  page,
  request,
}) => {
  const slug = await summit(request, 4)
  const first = await signedInPerson(request, 'First')
  await signInPage(page, 'Ada')
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 4)
  await shot('four-selected')
  await register(first, slug)
  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByRole('alert')).toContainText(/General admission.*3 left/)
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await expect(quantityOf(page, 'General admission')).toHaveText('3')
  await expect(oneMore(page, 'General admission')).toBeDisabled()
  await shot('updated-limit')
  await page.getByRole('button', { name: 'Register' }).click()
  await page.getByRole('link', { name: 'View your tickets' }).click()
  await expect(page.getByText('Unnamed', { exact: true })).toHaveCount(2)
  await shot('three-tickets')
})

test('a Buyer names every ticket, corrects a duplicate and sees the Attendees as owner', async ({
  page,
  request,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  const shot = screenshots(page)
  const guest = newEmail()
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 2)
  await page.getByRole('button', { name: 'Continue · Free' }).click()
  const first = page.getByRole('group', { name: /Ticket 1/ })
  const second = page.getByRole('group', { name: /Ticket 2/ })
  await expect(first.getByLabel('Name')).toHaveValue('Ada King')
  await expect(first.getByLabel('Email')).toHaveValue(buyer.email)
  await shot('prefilled')
  await page.getByRole('button', { name: 'Next ticket' }).click()
  await second.getByLabel('Name').fill('Grace Hopper')
  await second.getByLabel('Email').fill(buyer.email)
  await page.getByRole('button', { name: /^Ada King General/ }).click()
  await expect(second).toHaveCount(0)
  const submit = page.getByRole('button', { name: 'Register', exact: true })
  await submit.click()
  const refused = page.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await expect(refused.getByRole('alert')).toContainText('Ticket 2')
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(second.getByLabel('Email')).toBeFocused()
  await shot('duplicate')
  await second.getByLabel('Email').fill(guest)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await submit.click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await page.getByRole('link', { name: 'View your tickets' }).click()
  const graceTicket = page.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await expect(graceTicket.getByText('Unclaimed', { exact: true })).toBeVisible()
  const ownTicket = page.getByRole('listitem').filter({ hasText: 'Your ticket' })
  await expect(ownTicket.getByText(/^(Claimed|Unclaimed)$/)).toHaveCount(0)
  await shot('named-tickets')
  const email = await emailTo(guest, 'got you a ticket for Tech Summit')
  expect(email.Text).toContain('Ada King')
  expect(email.Text).toContain(`/my-tickets?event=${slug}`)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  const row = page.getByRole('row', { name: /Grace Hopper/ })
  await expect(row).toContainText(guest)
  await expect(row).toContainText(`Bought by Ada King (${buyer.email})`)
  await expect(row.getByText('Unclaimed', { exact: true })).toBeVisible()
  const own = page.getByRole('row', { name: /^Ada King/ })
  await expect(own).toContainText(buyer.email)
  await expect(own.getByText('Claimed', { exact: true })).toBeVisible()
  await expect(own).not.toContainText('Bought by')
  await row.scrollIntoViewIfNeeded()
  await shot('attendees')
  // Signing up with the named address claims the ticket.
  await signedInPerson(request, 'Grace Hopper', undefined, guest)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(graceTicket.getByText('Claimed', { exact: true })).toBeVisible()
  await graceTicket.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await shot('claimed-ticket')
})

test('a Buyer fills in named tickets one at a time', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit', namedTickets: true })
  await signInPage(page, 'Ada King')
  await page.setViewportSize({ width: 390, height: 844 })
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Get ticket' }).click()
  const next = page.getByRole('button', { name: 'Continue · Free' })
  const back = page.getByRole('button', { name: 'Back' })
  const row = (name: RegExp) => page.getByRole('button', { name })
  const fields = (ticket: number) =>
    page.getByRole('group', { name: `Ticket ${ticket} · General admission` })
  const submit = page.getByRole('button', { name: 'Register', exact: true })
  const lastRow = row(/^Ticket 3/)

  await next.click()
  await expect(fields(1).getByLabel('Name')).toHaveValue('Ada King')
  await expect(row(/Ready|to fill in/)).toHaveCount(0)
  await expect(row(/^Next ticket$/)).toHaveCount(0)
  await fields(1).scrollIntoViewIfNeeded()
  await shot('one-ticket')

  await back.click()
  await chooseTickets(page, 'General admission', 3)
  await next.click()
  await expect(row(/^Ada King.*Ready$/)).toHaveAttribute('aria-expanded', 'true')
  await expect(row(/^Ticket 2.*2 to fill in$/)).toHaveAttribute('aria-expanded', 'false')
  await expect(lastRow).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByLabel('Email')).toHaveCount(1)
  await fitsViewport(page)
  await lastRow.scrollIntoViewIfNeeded()
  await shot('rows')

  // By keyboard from here to the last row.
  await row(/^Next ticket$/).press('Enter')
  await expect(fields(2).getByLabel('Name')).toBeFocused()
  await page.keyboard.type('Grace Hopper')
  await expect(row(/^Grace Hopper.*1 to fill in$/)).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Tab')
  await page.keyboard.type('grace@nowhere')
  await expect(row(/^Grace Hopper.*1 to fill in$/)).toBeVisible()
  await expect(page.locator('[aria-invalid=true]')).toHaveCount(0)
  await lastRow.press('Space')
  await expect(lastRow).toHaveAttribute('aria-expanded', 'true')
  await expect(fields(2)).toHaveCount(0)
  await expect(row(/^Next ticket$/)).toHaveCount(0)

  await submit.click()
  const email = fields(2).getByLabel('Email')
  await expect(email).toBeFocused()
  await expect(email).toHaveValue('grace@nowhere')
  await expect(email).toHaveAccessibleDescription('Enter a valid email address.')
  await expect(page.getByLabel('Email')).toHaveCount(1)
  await fitsViewport(page)
  await shot('invalid-ticket-opened')
  await email.fill(newEmail())
  await expect(row(/^Grace Hopper.*Ready$/)).toBeVisible()

  await back.click()
  await chooseTickets(page, 'General admission', 2)
  await next.click()
  await expect(lastRow).toHaveCount(0)
  await expect(row(/^Ada King.*Ready$/)).toBeVisible()
  await expect(row(/^Grace Hopper.*Ready$/)).toBeVisible()
  await submit.scrollIntoViewIfNeeded()
  await shot('ready')
  await submit.click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
})

test('a named Attendee opens their email and claims their ticket by signing in with a code', async ({
  page,
  request,
}) => {
  const buyer = await signedInPerson(request, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  const email = newEmail()
  await register(buyer, slug, [
    { name: 'Ada King', email: buyer.email },
    { name: 'Grace Hopper', email },
  ])
  await setOwnClientIp(page)
  const shot = screenshots(page)
  await gotoHydrated(
    page,
    await linkInEmailTo(email, 'got you a ticket for Tech Summit', ticketsLink),
  )
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByLabel('6-digit code').fill(await codeFor(email))
  await shot('sign-in-code')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(`/my-tickets?event=${slug}`)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  await expect(tickets.getByText('Your ticket', { exact: true })).toBeVisible()
  await expect(tickets.getByRole('listitem').filter({ hasText: 'Ada King' })).toHaveCount(0)
  await tickets.scrollIntoViewIfNeeded()
  await shot('claimed-ticket')
  await gotoHydrated(page, '/')
  await expect(page.getByRole('link', { name: 'Tech Summit' })).toBeVisible()
  await shot('home')
})

test('a Person whose ticket arrived after sign-in claims it on their tickets page', async ({
  page,
  request,
}) => {
  const buyer = await signedInPerson(request, 'Buyer')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  const { email } = await signInPage(page, 'Grace')
  await register(buyer, slug, [{ name: 'Grace', email }])
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Continue · Free' }).click()
  await expect(page.getByRole('group', { name: /Ticket 1/ }).getByLabel('Email')).toHaveValue(email)
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Open your tickets to claim it.')
  await alert.scrollIntoViewIfNeeded()
  await shot('open-tickets-to-claim')
  await alert.getByRole('link', { name: 'View your tickets' }).click()
  await expect(page.getByRole('region', { name: 'Tickets' })).toContainText('Your ticket')
  await shot('claimed-on-tickets-page')
  await page.getByRole('link', { name: 'View the Event' }).click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()
})

test('a Buyer names an unnamed ticket, which emails its Attendee, and reloads after a newer change', async ({
  page,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit' })
  await publishEvent(buyer, org, slug)
  await register(buyer, slug, 2)
  const shot = screenshots(page)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  const unnamed = tickets.getByRole('listitem').filter({ hasText: 'Unnamed' })
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await unnamed.scrollIntoViewIfNeeded()
  await shot('unnamed-ticket')
  await unnamed.getByRole('button', { name: /Edit the details/ }).click()
  const guest = newEmail()
  await unnamed.getByLabel('Name').fill('Grace Hopper')
  await unnamed.getByLabel('Email').fill(guest)
  await shot('naming')
  await unnamed.getByRole('button', { name: 'Save' }).click()
  const named = tickets.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await expect(named.getByRole('button', { name: /Edit the details/ })).toBeVisible()
  await shot('named')
  const email = await emailTo(guest, 'got you a ticket for Tech Summit')
  expect(email.Text).toContain('Ada King')

  await named.getByRole('button', { name: /Edit the details/ }).click()
  const code = shortCodeOf(slug)
  const viewer = await buyer.rpc<{
    tickets: { id: string; edit: { version: number; email: string } | null }[]
  }>('event/getTickets', { code })
  const ticket = viewer.tickets.find((each) => each.edit)
  if (!ticket?.edit) throw new Error('No editable ticket')
  await buyer.rpc('event/editTicket', {
    code,
    registrationId: ticket.id,
    version: ticket.edit.version,
    attendee: { name: 'Grace B. Hopper', email: ticket.edit.email },
    answers: [],
  })
  await named.getByLabel('Name').fill('Grace M. Hopper')
  await named.getByRole('button', { name: 'Save' }).click()
  const alert = named.getByRole('alert')
  await expect(alert).toContainText('This ticket changed since you opened it.')
  await alert.scrollIntoViewIfNeeded()
  await shot('conflict')
  await alert.getByRole('button', { name: 'Reload' }).click()
  const reloaded = tickets.getByRole('listitem').filter({ hasText: 'Grace B. Hopper' })
  await expect(reloaded.getByLabel('Name')).toHaveValue('Grace B. Hopper')
  await expect(reloaded.getByRole('alert')).toHaveCount(0)
  await shot('reloaded')
})

test('a Buyer is told which ticket names an address that was emailed too often, and uses another', async ({
  page,
  request,
}) => {
  const event = { title: 'Tech Summit', namedTickets: true }
  const guest = newEmail()
  const flooder = await signedInPerson(request, 'Mallory')
  const flooded = await publishedEvent(request, event)
  for (let round = 0; round < 5; round++) {
    await register(flooder, flooded, [{ name: 'Grace Hopper', email: guest }])
    const code = shortCodeOf(flooded)
    const { tickets } = await flooder.rpc<{ tickets: { id: string }[] }>('event/getTickets', {
      code,
    })
    // Oldest first, the cancelled ones included.
    await flooder.rpc('event/cancelRegistration', { code, registrationId: tickets.at(-1)?.id })
  }
  const slug = await publishedEvent(request, event)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 2)
  await page.getByRole('button', { name: 'Continue · Free' }).click()
  const second = page.getByRole('group', { name: /Ticket 2/ })
  await page.getByRole('button', { name: 'Next ticket' }).click()
  await second.getByLabel('Name').fill('Grace Hopper')
  await second.getByLabel('Email').fill(guest)
  const submit = page.getByRole('button', { name: 'Register', exact: true })
  await submit.click()
  const refused = page.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await expect(refused.getByRole('alert')).toHaveText(
    "Ticket 2's email address was sent too many tickets in the last hour. Try again later.",
  )
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(second.getByLabel('Email')).toBeFocused()
  await shot('emailed-too-often')
  const other = newEmail()
  await second.getByLabel('Email').fill(other)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await submit.click()
  await expect(panel(page).getByText("You're registered")).toBeVisible()

  await page.getByRole('link', { name: 'View your tickets' }).click()
  const named = page.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await named.getByRole('button', { name: /Edit the details/ }).click()
  await named.getByLabel('Email').fill(guest)
  await named.getByRole('button', { name: 'Save' }).click()
  await expect(named.getByRole('alert')).toHaveText(
    "This ticket's email address was sent too many tickets in the last hour. Try again later.",
  )
  await named.getByRole('alert').scrollIntoViewIfNeeded()
  await shot('edit-refused')
})

test('a Buyer cancels one ticket of their Order, which emails its Attendee, and keeps the rest', async ({
  page,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  const guest = newEmail()
  await register(buyer, slug, [
    { name: 'Ada King', email: buyer.email },
    { name: 'Grace Hopper', email: guest },
  ])
  const shot = screenshots(page)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  const grace = tickets.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await grace.scrollIntoViewIfNeeded()
  await shot('order')

  await grace.getByRole('button', { name: /Cancel this General admission ticket/ }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText("We'll email Grace Hopper that their ticket was cancelled.")
  await expect(dialog).toContainText("This can't be undone")
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await shot('confirm-cancel')
  await dialog.getByRole('button', { name: 'Cancel ticket' }).click()

  await expect(dialog).toBeHidden()
  await expect(grace).toContainText('Ticket cancelled')
  await expect(grace.getByRole('button')).toHaveCount(0)
  await expect(tickets.getByRole('button', { name: /QR code/ })).toHaveCount(1)
  await expect(tickets.getByText('Your ticket', { exact: true })).toBeVisible()
  await shot('cancelled')

  await openEmailTo(page, guest, 'Your ticket for Tech Summit was cancelled')
  await expect(page.getByText('Ada King cancelled your ticket for Tech Summit')).toBeVisible()
  await expect(page.getByText(/refund/)).toHaveCount(0)
  await shot('guest-email')
})

test('a Buyer sees a checked-in ticket locked, with the rest of the Order editable', async ({
  page,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  const guest = newEmail()
  await register(buyer, slug, [
    { name: 'Ada King', email: buyer.email },
    { name: 'Grace Hopper', email: guest },
  ])
  await checkIn(guest)
  const shot = screenshots(page)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  const grace = tickets.getByRole('listitem').filter({ hasText: 'Grace Hopper' })
  const own = tickets.getByRole('listitem').filter({ hasText: 'Your ticket' })
  await gotoHydrated(page, `/my-tickets?event=${slug}`)

  await expect(grace).toContainText("Checked in, so it can't be changed or cancelled")
  // Its QR code still shows, but nothing changes it.
  await expect(grace.getByRole('button', { name: /Show QR code/ })).toBeVisible()
  await expect(grace.getByRole('button')).toHaveCount(1)
  await expect(
    own.getByRole('button', { name: /Cancel this General admission ticket/ }),
  ).toBeVisible()
  await grace.getByText('Checked in').scrollIntoViewIfNeeded()
  await shot('checked-in-ticket')
})

test('a signed-out visitor is offered tickets while the Event is running, until it ends', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await startEvent(slug)
  const shot = screenshots(page)
  await page.setViewportSize({ width: 390, height: 844 })

  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Get ticket' }).click()
  await settled(page)
  await page.getByRole('button', { name: 'Continue · Free' }).click()
  await expect(page.getByText('How do you want to continue?')).toBeVisible()
  await expect(page.getByRole('main').getByText('Registration closed')).toHaveCount(0)
  await shot('running')

  await endEvent(slug)
  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByRole('main').getByText('Registration closed')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Get ticket' })).toHaveCount(0)
  await shot('ended')
})

test('a Buyer registers, names one ticket and cancels another while the Event is running', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await startEvent(slug)
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 3)
  await shot('tickets-offered')
  await page.getByRole('button', { name: 'Register' }).click()
  await page.getByRole('link', { name: 'View your tickets' }).click()

  const seats = page.getByRole('region', { name: 'Tickets' }).getByRole('listitem')
  await expect(seats).toHaveCount(3)
  await shot('tickets')
  const unnamed = seats.filter({ hasText: 'Unnamed' })
  await unnamed
    .first()
    .getByRole('button', { name: /Edit the details/ })
    .click()
  const guest = newEmail()
  await seats.getByRole('textbox', { name: 'Name' }).fill('Grace Hopper')
  await seats.getByRole('textbox', { name: 'Email' }).fill(guest)
  await seats.getByRole('button', { name: 'Save' }).click()
  await expect(seats.filter({ hasText: 'Grace Hopper' })).toBeVisible()
  await shot('named')
  await emailTo(guest, 'got you a ticket for Tech Summit')

  await unnamed.getByRole('button', { name: /Cancel this/ }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel ticket' }).click()
  await expect(page.getByText('Ticket cancelled')).toBeVisible()
  await shot('cancelled')
})

test('a Buyer can still read tickets after the Event ends, without codes or actions', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  const buyer = await signInPage(page, 'Ada King')
  await register(buyer, slug, 2)
  await endEvent(slug)
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByRole('main').getByText('Registration closed')).toBeVisible()
  await page.getByRole('link', { name: 'View your tickets' }).click()
  const tickets = page.getByRole('region', { name: 'Tickets' })
  await expect(tickets.getByRole('listitem')).toHaveCount(2)
  await expect(tickets.getByRole('button')).toHaveCount(0)
  await shot('ended')
})
