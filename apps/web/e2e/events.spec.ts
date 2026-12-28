import type { Locator, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import {
  addMember,
  createEvent,
  createOrg,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { eventGroup } from './event-group'
import { fillEventTimes } from './event-times'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated, reloadHydrated } from './session'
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
  await expect(eventGroup(page, 'About').getByRole('textbox')).toHaveCount(3)
  await expect(eventGroup(page, 'When').getByLabel(/^(Starts|Ends|Time zone)$/)).toHaveCount(3)
  await expect(eventGroup(page, 'When').getByLabel(/^(Start|End) time$/)).toHaveCount(2)
  await expect(eventGroup(page, 'Where').getByLabel(/^(Location|Venue|Address)$/)).toHaveCount(3)
  await expect(
    eventGroup(page, 'Tickets').getByLabel(/^(Currency|Name every ticket)$/),
  ).toHaveCount(2)
  await page.getByLabel('Title').fill('Tech Summit')
  await page.getByLabel('Category').fill('Conference')
  await page.getByLabel('Description').fill('Talks and workshops.')
  await fillEventTimes(page, { starts: '2099-05-20T09:00', ends: '2099-05-20T08:00' })
  await page.getByLabel('Time zone').click()
  await page.getByPlaceholder('Search a city, region or offset').fill('athens')
  await page.keyboard.press('Enter')
  await page.getByLabel('Venue').fill('Megaron')
  await page.getByLabel('Address').fill('Vasilissis Sofias, Athens')
  await expect(page.getByRole('radio', { name: 'EUR' })).toBeChecked()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Must be after the start')).toBeVisible()
  await shot('end-before-start')

  const named = page.getByLabel('Name every ticket')
  await expect(named).not.toBeChecked()
  await named.check()
  await shot('name-every-ticket')
  await fillEventTimes(page, { ends: '2099-05-20T17:00' })
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Skip' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}/events/tech-summit-[a-z2-9]{8}$`))
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Event', exact: true }).click()
  await expect(page.getByLabel('Starts')).toHaveValue('Wed, 20 May 2099')
  await expect(page.getByLabel('Start time')).toHaveValue('09:00')
  await expect(page.getByLabel('Time zone')).toHaveText('Athens GMT+3')
  await expect(page.getByLabel('Category')).toHaveValue('Conference')
  await expect(named).toBeChecked()
  await expect(eventGroup(page)).toHaveText([/^About/, /^When/, /^Where/, /^Tickets/])
  await shot('created')
  await named.uncheck()
  await page.getByLabel('Category').clear()

  await page.getByLabel('Title').fill('Tech Summit 2027')
  await page.getByRole('radio', { name: 'Online' }).check()
  await page.getByLabel('Join link').fill('https://meet.example.com/summit')
  await page.getByRole('radio', { name: 'GBP' }).check()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(page).toHaveURL(/\/events\/tech-summit-2027-[a-z2-9]{8}\/details$/)

  await reloadHydrated(page)
  await expect(page.getByRole('heading', { name: 'Tech Summit 2027' })).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Online' })).toBeChecked()
  await expect(page.getByLabel('Join link')).toHaveValue('https://meet.example.com/summit')
  await expect(page.getByRole('radio', { name: 'GBP' })).toBeChecked()
  await expect(page.getByLabel('Category')).toHaveValue('')
  await expect(named).not.toBeChecked()
  await shot('edited')

  await page.getByRole('link', { name: 'Back to Events' }).click()
  await expect(page.getByRole('link', { name: 'Tech Summit 2027' })).toBeVisible()
  await shot('listed')
})

test('an owner creates an Event with a Performer and a Session on a phone by keyboard alone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const { keyboard } = page
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  /** Tabs to the control labelled `name` in `scope`; a browser's own time field takes several Tabs. */
  const tabTo = async (name: string, scope: Page | Locator = page) => {
    const control = scope.getByLabel(name, { exact: true }).or(scope.getByRole('button', { name }))
    for (let press = 0; press < 40; press++) {
      if (await control.first().evaluate((el) => el === document.activeElement)) return
      await keyboard.press('Tab')
    }
    await expect(control.first()).toBeFocused()
  }

  await gotoHydrated(page, `/orgs/${org.slug}/events/new`)
  await tabTo('Title')
  await keyboard.press('Enter')
  await expect(page.getByLabel('Title')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByLabel('Title')).toHaveAccessibleDescription(/title/i)
  await fitsViewport(page)
  await shot('refused')
  await keyboard.type('Tech Summit')
  await tabTo('Starts')
  await keyboard.type('20 may 2099')
  await fitsViewport(page)
  await tabTo('Start time')
  await keyboard.type('9')
  await fitsViewport(page)
  await tabTo('End time')
  await keyboard.type('5pm')
  await tabTo('In person')
  await keyboard.press('ArrowRight')
  await tabTo('Join link')
  await keyboard.type('https://meet.example.com/summit')
  await tabTo('Name every ticket')
  await keyboard.press('Space')
  await expect(page.getByLabel('Name every ticket')).toBeChecked()
  await tabTo('Next')
  await keyboard.press('Enter')
  await expect(page).toHaveURL(/\/media$/)
  await fitsViewport(page)

  await gotoHydrated(page, page.url().replace(/media$/, 'line-up'))
  await tabTo('Add person')
  await keyboard.press('Enter')
  await tabTo('Name', dialog)
  await keyboard.type('Ada Lovelace')
  await fitsViewport(page)
  await tabTo('Save person', dialog)
  await keyboard.press('Enter')
  await expect(page.getByRole('listitem')).toContainText('Ada Lovelace')
  await fitsViewport(page)
  await shot('performer')

  await gotoHydrated(page, page.url().replace(/line-up$/, 'agenda'))
  await tabTo('Add Session')
  await keyboard.press('Enter')
  await tabTo('Title', dialog)
  await keyboard.type('Opening keynote')
  await tabTo('Starts', dialog)
  await keyboard.type('1000AM')
  await tabTo('Ends', dialog)
  await keyboard.type('1100AM')
  await tabTo('Ada Lovelace', dialog)
  await keyboard.press('Space')
  await fitsViewport(page)
  await tabTo('Save Session', dialog)
  await keyboard.press('Enter')
  await expect(page.getByRole('listitem')).toContainText('Ada Lovelace')
  await fitsViewport(page)
  await shot('session')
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
  await expect(eventGroup(page, 'About')).toContainText('No description.')
  await expect(eventGroup(page, 'When')).toContainText('Europe/Athens')
  await expect(eventGroup(page, 'Where')).toContainText('Vasilissis Sofias, Athens')
  await expect(eventGroup(page, 'Tickets')).toContainText('EUR')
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
  await expect(page.getByRole('radio', { name: 'GBP' })).toBeChecked()
  await shot('currency-from-stripe')
  await page.getByLabel('Title').fill('Tech Summit')
  await fillEventTimes(page, { starts: '2099-05-20T09:00', ends: '2099-05-20T17:00' })
  await page.getByLabel('Venue').fill('Megaron')
  await page.getByLabel('Address').fill('Vasilissis Sofias, Athens')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Skip' }).click()

  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await page.getByRole('link', { name: 'Event', exact: true }).click()
  await reloadHydrated(page)
  await expect(page.getByRole('radio', { name: 'GBP' })).toBeChecked()
})
