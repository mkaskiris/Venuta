import type { APIRequestContext } from '@playwright/test'
import {
  createEvent,
  createOrg,
  newEmail,
  publishEvent,
  publishedEvent,
  register,
  signedInPerson,
  signInPage,
  supportEmail,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo } from './mailpit'
import { gotoHydrated, setOwnClientIp, signIn } from './session'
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
  await expect(page.getByText("You're registered")).toBeVisible()
  await expect(page.getByText(joinLink)).toBeVisible()
  await expect(page.getByRole('link', { name: supportEmail })).toHaveAttribute(
    'href',
    `mailto:${supportEmail}`,
  )
  await shot('registered')

  const email = await emailTo(attendee.email, "You're registered for Tech Summit")
  expect(email.Text).toContain(joinLink)
  expect(email.Text).toContain(supportEmail)
  expect(email.Attachments).toEqual([
    expect.objectContaining({ FileName: `${slug}.ics`, ContentType: 'text/calendar' }),
  ])

  await gotoHydrated(page, '/')
  await expect(page.getByRole('link', { name: 'Tech Summit' })).toBeVisible()
  await shot('your-events')
  await page.getByRole('link', { name: 'Tech Summit' }).click()

  await page.getByRole('button', { name: 'Cancel registration' }).click()
  await expect(page.getByRole('button', { name: 'Register' })).toBeVisible()
  await expect(page.getByText(joinLink)).toHaveCount(0)
  await shot('cancelled')

  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText("You're registered")).toBeVisible()
  await shot('registered-again')
})

test('a signed-out visitor signs in from an Event and comes back to register', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const email = newEmail()
  await signedInPerson(request, 'Ada Attendee', undefined, email)
  await setOwnClientIp(page)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await shot('signed-out')
  await page.getByRole('link', { name: 'Use a password' }).click()
  await expect(page).toHaveURL(/\/sign-in\?redirect=/)
  await expect(page.getByLabel('Password')).toBeVisible()
  await signIn(page, email, 'correct horse battery staple')

  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText("You're registered")).toBeVisible()
  await shot('registered')
})

test('a visitor sees a full Event as sold out', async ({ page, request }) => {
  const slug = await summit(request, 1)
  const first = await signedInPerson(request, 'First')
  await register(first, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)

  await expect(page.getByText('Sold out')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Use a password' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Email me a code' })).toHaveCount(0)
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

  await expect(page.getByText('Sold out')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Register' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Email me a code' })).toHaveCount(0)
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
  const quantity = page.getByRole('combobox', { name: 'Quantity for General admission' })
  await quantity.selectOption('4')
  await shot('four-selected')
  await register(first, slug)
  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByRole('alert')).toContainText(/General admission.*3 left/)
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await expect(quantity.getByRole('option')).toHaveText(['0', '1', '2', '3'])
  await expect(quantity).toHaveValue('3')
  await shot('updated-limit')
  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText('Unnamed', { exact: true })).toHaveCount(2)
  await shot('three-tickets')
})

test('a Buyer names every ticket, corrects a duplicate and sees the Attendees as owner', async ({
  page,
}) => {
  const buyer = await signInPage(page, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  const shot = screenshots(page)
  const guest = newEmail()
  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('combobox', { name: 'Quantity for General admission' }).selectOption('2')
  const first = page.getByRole('group', { name: /Ticket 1/ })
  const second = page.getByRole('group', { name: /Ticket 2/ })
  await expect(first.getByLabel('Name')).toHaveValue('Ada King')
  await expect(first.getByLabel('Email')).toHaveValue(buyer.email)
  await second.getByLabel('Name').fill('Grace Hopper')
  await second.getByLabel('Email').fill(buyer.email)
  await shot('prefilled')
  const submit = page.getByRole('button', { name: 'Register', exact: true })
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('Ticket 2')
  await shot('duplicate')
  await second.getByLabel('Email').fill(guest)
  await submit.click()
  await expect(page.getByText("You're registered")).toBeVisible()
  await expect(page.getByText('Grace Hopper', { exact: true })).toBeVisible()
  await shot('named-tickets')
  const email = await emailTo(guest, 'You have a ticket for Tech Summit')
  expect(email.Text).toContain('Ada King')
  expect(email.Text).toContain(`/events/${slug}`)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  const row = page.getByRole('row', { name: /Grace Hopper/ })
  await expect(row).toContainText(guest)
  await expect(page.getByRole('row', { name: /Ada King/ })).toContainText(buyer.email)
  await row.scrollIntoViewIfNeeded()
  await shot('attendees')
})
