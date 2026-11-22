import { expect, test } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import { createEvent, createOrg, publishEvent, signedInPerson, signInPage } from './arrange'
import { emailTo } from './mailpit'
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
  await attendee.rpc('event/register', { code: shortCodeOf(slug) })
  const note = page.getByText('Attendees will receive an email update (1 registered).')
  const shot = screenshots(page)

  await page.goto(`/orgs/${org.slug}/events/${slug}`)
  await expect(page.getByText('1 registered')).toBeVisible()
  await shot('published-event')

  await page.getByLabel('Title').fill('Tech Summit 2027')
  await expect(note).toHaveCount(0)
  await shot('title-changed-no-note')

  await page.getByLabel('Starts').fill('2027-05-20T10:00')
  await expect(note).toBeVisible()
  await shot('start-changed-note')

  await page.getByLabel('Starts').fill('2027-05-20T09:00')
  await expect(note).toHaveCount(0)
  await page.getByLabel('Venue').fill('Onassis Stegi')
  await expect(note).toBeVisible()
  await shot('venue-changed-note')

  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(note).toHaveCount(0)
  await shot('saved')

  const email = await emailTo(attendee.email, 'Tech Summit 2027 has changed')
  expect(email.Text).toContain(
    'Where: Megaron, Vasilissis Sofias, Athens → Onassis Stegi, Vasilissis Sofias, Athens',
  )
  expect(email.Text).not.toContain('When:')
  expect(email.Attachments).toEqual([expect.objectContaining({ ContentType: 'text/calendar' })])
})
