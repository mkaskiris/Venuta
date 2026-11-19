import { expect, test } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import {
  createEvent,
  createOrg,
  newEmail,
  publishEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { emailTo } from './mailpit'
import { signIn, useOwnClientIp } from './session'
import { screenshots } from './shots'

const joinLink = 'https://meet.example.com/summit'

/** A Published online Event run by a new Org; returns its URL segment. */
async function publishedEvent(request: Parameters<typeof signedInPerson>[0], capacity?: number) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    location: { kind: 'online', url: joinLink },
    capacity: capacity ?? null,
  })
  await publishEvent(owner, org, slug)
  return slug
}

test('a Person registers, gets the confirmation email, cancels and registers again', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request)
  const attendee = await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)

  await page.goto(`/events/${slug}`)
  await expect(page.getByText(joinLink)).toHaveCount(0)
  await shot('not-registered')

  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText("You're registered")).toBeVisible()
  await expect(page.getByText(joinLink)).toBeVisible()
  await shot('registered')

  const email = await emailTo(attendee.email, "You're registered for Tech Summit")
  expect(email.Text).toContain(joinLink)
  expect(email.Attachments).toEqual([
    expect.objectContaining({ FileName: `${slug}.ics`, ContentType: 'text/calendar' }),
  ])

  await page.goto('/')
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
  const slug = await publishedEvent(request)
  const email = newEmail()
  await signedInPerson(request, 'Ada Attendee', undefined, email)
  await useOwnClientIp(page)
  const shot = screenshots(page)

  await page.goto(`/events/${slug}`)
  await shot('signed-out')
  await page.getByRole('link', { name: 'Sign in to register' }).click()
  await signIn(page, email, 'correct horse battery staple')

  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText("You're registered")).toBeVisible()
  await shot('registered')
})

test('a visitor sees a full Event as sold out', async ({ page, request }) => {
  const slug = await publishedEvent(request, 1)
  const first = await signedInPerson(request, 'First')
  await first.rpc('event/register', { code: shortCodeOf(slug) })
  const shot = screenshots(page)

  await page.goto(`/events/${slug}`)

  await expect(page.getByText('Sold out')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in to register' })).toHaveCount(0)
  await shot('sold-out')
})
