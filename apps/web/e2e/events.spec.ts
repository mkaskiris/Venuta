import { shortCodeOf } from '@venuta/core'
import {
  addMember,
  createEvent,
  createOrg,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test('an admin creates a Draft Event and edits it', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events`)
  await expect(page.getByText('No Events yet.')).toBeVisible()
  await shot('no-events')

  await page.getByRole('link', { name: 'New Event' }).click()
  await page.getByLabel('Title').fill('Tech Summit')
  await page.getByLabel('Category').fill('Conference')
  await page.getByLabel('Description').fill('Talks and workshops.')
  await page.getByLabel('Starts').fill('2099-05-20T09:00')
  await page.getByLabel('Ends').fill('2099-05-20T08:00')
  await page.getByLabel('Time zone').selectOption('Europe/Athens')
  await page.getByLabel('Venue').fill('Megaron')
  await page.getByLabel('Address').fill('Vasilissis Sofias, Athens')
  await expect(page.getByLabel('Currency')).toHaveValue('EUR')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(
    page.getByText(
      'Enter an end date and time in the future, after the start, no later than the year 9000.',
    ),
  ).toBeVisible()
  await shot('end-before-start')

  const named = page.getByLabel('Name every ticket')
  await expect(named).not.toBeChecked()
  await named.check()
  await shot('name-every-ticket')
  await page.getByLabel('Ends').fill('2099-05-20T17:00')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Skip' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}/events/tech-summit-[a-z2-9]{8}$`))
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Event', exact: true }).click()
  await expect(page.getByLabel('Starts')).toHaveValue('2099-05-20T09:00')
  await expect(page.getByLabel('Time zone')).toHaveValue('Europe/Athens')
  await expect(page.getByLabel('Category')).toHaveValue('Conference')
  await expect(named).toBeChecked()
  await shot('created')
  await named.uncheck()
  await page.getByLabel('Category').clear()

  await page.getByLabel('Title').fill('Tech Summit 2027')
  await page.getByLabel('Location').selectOption('online')
  await page.getByLabel('Join link').fill('https://meet.example.com/summit')
  await page.getByLabel('Currency').selectOption('GBP')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(page).toHaveURL(/\/events\/tech-summit-2027-[a-z2-9]{8}\/details$/)

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Tech Summit 2027' })).toBeVisible()
  await expect(page.getByLabel('Location')).toHaveValue('online')
  await expect(page.getByLabel('Join link')).toHaveValue('https://meet.example.com/summit')
  await expect(page.getByLabel('Currency')).toHaveValue('GBP')
  await expect(page.getByLabel('Category')).toHaveValue('')
  await expect(named).not.toBeChecked()
  await shot('edited')

  await page.getByRole('link', { name: 'Back to Events' }).click()
  await expect(page.getByRole('link', { name: 'Tech Summit 2027' })).toBeVisible()
  await shot('listed')
})

test('staff see an Event but cannot change it', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addMember(owner, org, await signInPage(page, 'Stacy Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events`)
  await expect(page.getByRole('link', { name: 'New Event' })).toHaveCount(0)
  await shot('events-list')

  await page.getByRole('link', { name: 'Tech Summit' }).click()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
  await expect(page.getByText('Megaron')).toBeVisible()
  await page.getByRole('link', { name: 'Event', exact: true }).click()
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0)
  await shot('read-only')

  await gotoHydrated(page, `/orgs/${org.slug}/events/an-old-title-${shortCodeOf(slug)}`)
  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))

  await gotoHydrated(page, `/orgs/${org.slug}/events/new`)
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
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await renameEvent(owner, org, slug, 'Tech Summit by Olive')
  // Past the query's staleTime, so a refocus refetches it.
  await page.clock.fastForward('00:31')
  const refetched = page.waitForResponse((response) =>
    response.url().includes('/api/rpc/event/get'),
  )
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  )
  await refetched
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

test('a new Event is saved in the currency its form shows', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  // The server sees no Stripe account (EUR); the form is told the account settles in GBP.
  await page.route(
    '**/api/rpc/paymentAccount/status',
    async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      body.json = { state: 'can_take_payments', defaultCurrency: 'gbp', displayName: 'Acme' }
      await route.fulfill({ response, json: body })
    },
    { times: 1 },
  )
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/new`)
  await expect(page.getByLabel('Currency')).toHaveValue('GBP')
  await shot('currency-from-stripe')
  await page.getByLabel('Title').fill('Tech Summit')
  await page.getByLabel('Starts').fill('2099-05-20T09:00')
  await page.getByLabel('Ends').fill('2099-05-20T17:00')
  await page.getByLabel('Venue').fill('Megaron')
  await page.getByLabel('Address').fill('Vasilissis Sofias, Athens')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Skip' }).click()

  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await page.getByRole('link', { name: 'Event', exact: true }).click()
  await page.reload()
  await expect(page.getByLabel('Currency')).toHaveValue('GBP')
})
