import { expect, test } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import {
  addMember,
  createEvent,
  createOrg,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { screenshots } from './shots'

test('an admin creates a Draft Event and edits it', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const shot = screenshots(page)

  await page.goto(`/orgs/${org.slug}/events`)
  await expect(page.getByText('No Events yet.')).toBeVisible()
  await shot('no-events')

  await page.getByRole('link', { name: 'New Event' }).click()
  await page.getByLabel('Title').fill('Tech Summit')
  await page.getByLabel('Description').fill('Talks and workshops.')
  await page.getByLabel('Starts').fill('2027-05-20T09:00')
  await page.getByLabel('Ends').fill('2027-05-20T08:00')
  await page.getByLabel('Time zone').selectOption('Europe/Athens')
  await page.getByLabel('Venue').fill('Megaron')
  await page.getByLabel('Address').fill('Vasilissis Sofias, Athens')
  await page.getByLabel('Capacity').fill('200')
  await page.getByRole('button', { name: 'Create Event' }).click()
  await expect(
    page.getByText('Enter an end date and time after the start, no later than the year 9000.'),
  ).toBeVisible()
  await shot('end-before-start')

  await page.getByLabel('Ends').fill('2027-05-20T17:00')
  await page.getByRole('button', { name: 'Create Event' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}/events/tech-summit-[a-z2-9]{8}$`))
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Starts')).toHaveValue('2027-05-20T09:00')
  await expect(page.getByLabel('Time zone')).toHaveValue('Europe/Athens')
  await shot('created')

  await page.getByLabel('Title').fill('Tech Summit 2027')
  await page.getByLabel('Location').selectOption('online')
  await page.getByLabel('Join link').fill('https://meet.example.com/summit')
  await page.getByLabel('Capacity').fill('')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(page).toHaveURL(/\/events\/tech-summit-2027-[a-z2-9]{8}$/)

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Tech Summit 2027' })).toBeVisible()
  await expect(page.getByLabel('Location')).toHaveValue('online')
  await expect(page.getByLabel('Join link')).toHaveValue('https://meet.example.com/summit')
  await expect(page.getByLabel('Capacity')).toHaveValue('')
  await shot('edited')

  await page.getByRole('link', { name: 'Back to Events' }).click()
  await expect(page.getByRole('link', { name: 'Tech Summit 2027' })).toBeVisible()
  await shot('listed')
})

test('staff see an Event but cannot change it', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', capacity: 200 })
  await addMember(owner, org, await signInPage(page, 'Stacy Staff'), 'staff')
  const shot = screenshots(page)

  await page.goto(`/orgs/${org.slug}/events`)
  await expect(page.getByRole('link', { name: 'New Event' })).toHaveCount(0)
  await shot('events-list')

  await page.getByRole('link', { name: 'Tech Summit' }).click()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(page.getByText('Megaron')).toBeVisible()
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0)
  await shot('read-only')

  await page.goto(`/orgs/${org.slug}/events/an-old-title-${shortCodeOf(slug)}`)
  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))

  await page.goto(`/orgs/${org.slug}/events/new`)
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}/events$`))
})

test('a save from an outdated copy is refused, and Reload brings the latest Event', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const shot = screenshots(page)

  await page.clock.install()
  await page.goto(`/orgs/${org.slug}/events/${slug}`)
  await renameEvent(owner, org, slug, 'Tech Summit by Olive')
  // Past the query's staleTime, so a refocus refetches it.
  await page.clock.fastForward('00:31')
  // Retried: before hydration nothing listens for the event, so it refetches nothing.
  await expect(async () => {
    const refetched = page.waitForResponse(
      (response) => response.url().includes('/api/rpc/event/get'),
      { timeout: 1000 },
    )
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    )
    await refetched
  }).toPass()
  await page.getByLabel('Description').fill('Talks and workshops.')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(
    page.getByText('This Event changed since you opened it. Reload to see the latest version.'),
  ).toBeVisible()
  await shot('conflict')

  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(page.getByLabel('Title')).toHaveValue('Tech Summit by Olive')
  await expect(page.getByLabel('Description')).toHaveValue('')
  await page.getByLabel('Description').fill('Talks and workshops.')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tech Summit by Olive' })).toBeVisible()
  await shot('saved-after-reload')
})
