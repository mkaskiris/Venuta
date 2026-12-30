import {
  cancelEvent,
  createEvent,
  createOrg,
  endEvent,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { eventGroup } from './event-group'
import { fillEventTimes } from './event-times'
import { expect, test } from './fixtures'
import { emailTo } from './mailpit'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test('an owner moves an Event, is told its attendee will be emailed, and the attendee gets the change', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const attendee = await signedInPerson(request, 'Ada Attendee')
  await register(attendee, slug)
  const note = page.getByText(
    'We’ll email ticket holders and buyers who are still paying (1 registered).',
  )
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await expect(page.getByLabel('Title')).toHaveValue('Tech Summit')
  await shot('published-event')

  await page.getByLabel('Title').fill('Tech Summit 2027')
  await expect(note).toHaveCount(0)
  await shot('title-changed-no-note')

  await fillEventTimes(page, { starts: '2099-05-20T10:00' })
  await expect(note).toBeVisible()
  await note.scrollIntoViewIfNeeded()
  await shot('start-changed-note')

  await fillEventTimes(page, { starts: '2099-05-20T09:00' })
  await expect(note).toHaveCount(0)
  await page.getByLabel('Venue').fill('Onassis Stegi')
  await expect(note).toBeVisible()
  await note.scrollIntoViewIfNeeded()
  await shot('venue-changed-note')

  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(note).toHaveCount(0)
  await shot('saved')

  const email = await emailTo(attendee.email, 'New place for Tech Summit 2027')
  expect(email.Text).toContain('Onassis Stegi')
  expect(email.Text).toContain('Was: Megaron, Vasilissis Sofias, Athens')
  expect(email.Text).not.toContain('When')
  expect(email.Attachments).toEqual([expect.objectContaining({ ContentType: 'text/calendar' })])
})

test('an owner sees an ended Event read-only, with no Save', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Last Year Summit' })
  await publishEvent(owner, org, slug)
  await endEvent(slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await expect(page.getByText("This Event has ended, so it can't be changed.")).toBeVisible()
  await expect(eventGroup(page)).toHaveText([/^About/, /^When/, /^Where/, /^Tickets/])
  await expect(page.getByText('Vasilissis Sofias, Athens')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await shot('ended-read-only')
})

test('an owner saving an Event cancelled since the form opened is told so and sees it read-only', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await page.getByLabel('Title').fill('Tech Summit 2027')
  await shot('editing')

  await cancelEvent(owner, org, slug)
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await expect(page.getByText("This Event was cancelled, so it can't be edited.")).toBeVisible()
  // The form shows the same message on refusal; only the read-only view drops the fields.
  await expect(page.getByLabel('Title')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Tech Summit', exact: true })).toBeVisible()
  await shot('refused-read-only')
})
