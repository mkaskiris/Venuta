import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import {
  createEvent,
  createOrg,
  endEvent,
  publishEvent,
  publishedEvent,
  registerAsSold,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const joinLink = 'https://meet.example.com/summit'

test('an owner publishes an Event, the public sees it without the join link, and it goes back to Draft', async ({
  page,
  browser,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    location: { kind: 'online', url: joinLink },
  })
  const visitorContext = await browser.newContext({ timezoneId: 'America/New_York' })
  const visitor = await visitorContext.newPage()
  const shot = screenshots(page)
  const visitorShot = screenshots(visitor)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
  await shot('draft')

  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  await shot('published')

  await page.getByRole('link', { name: 'View public page' }).click()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await expect(page.getByText(joinLink)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Manage' })).toBeVisible()
  await shot('public-page-as-member')

  await visitor.goto(`/events/${slug}`)
  await expect(visitor.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await expect(visitor.getByText('Hosted by Acme')).toBeVisible()
  await expect(visitor.getByText(/^Your time: /).first()).toBeVisible()
  await expect(visitor.getByText(joinLink)).toHaveCount(0)
  await expect(visitor.getByRole('link', { name: 'Manage' })).toHaveCount(0)
  await visitorShot('public-page-signed-out')

  const stale = await request.get(`/events/an-old-title-${shortCodeOf(slug)}`, { maxRedirects: 0 })
  expect(stale.status()).toBe(301)
  expect(stale.headers().location).toMatch(new RegExp(`/events/${slug}$`))
  await visitor.goto(`/events/${shortCodeOf(slug)}`)
  await expect(visitor).toHaveURL(new RegExp(`/events/${slug}$`))

  await page.getByRole('link', { name: 'Manage' }).click()
  await page.getByRole('button', { name: 'Move to Draft' }).click()
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'View public page' })).toHaveCount(0)
  await shot('back-to-draft')

  await visitor.reload()
  await expect(visitor.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await visitorShot('draft-not-found')
  await visitorContext.close()
})

test('an owner cannot move an Event back to Draft while a buyer’s payment is pending', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const buyer = await signedInPerson(request, 'Pia Pending')
  await registerAsSold(buyer, slug, { status: 'pending', priceCents: 12100 })
  const shot = screenshots(page)
  const row = page.getByRole('row', { name: /Pia Pending/ })
  const published = page.locator('main > header').getByText('Published', { exact: true })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await expect(row).toContainText('Awaiting payment')
  await row.scrollIntoViewIfNeeded()
  await shot('payment-pending')

  await page.getByRole('button', { name: 'Move to Draft' }).click()
  const refusal = page.getByText(
    "People are registered for this Event, so it can't go back to Draft.",
  )
  await expect(refusal).toBeVisible()
  await expect(published).toBeVisible()
  await refusal.scrollIntoViewIfNeeded()
  await shot('back-to-draft-refused')

  await page.reload()
  await expect(published).toBeVisible()
})

test('a signed-out visitor sees that a Published Event has ended', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Last Year Summit' })
  await endEvent(slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByRole('heading', { name: 'Last Year Summit' })).toBeVisible()
  await expect(page.getByText('Ended', { exact: true })).toBeVisible()
  await expect(page.getByText('Megaron')).toBeVisible()
  await shot('ended')
})

test('an owner publishes an Event, then edits its title and saves without a reload', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  await shot('published')

  await page.getByLabel('Title').fill('Tech Summit 2027')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tech Summit 2027' })).toBeVisible()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  await shot('saved-after-publish')
})

test('an owner cannot publish while a save is pending, nor save while publishing', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const save = page.getByRole('button', { name: 'Save' })
  const publish = page.getByRole('button', { name: 'Publish' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  const releaseSave = await holdRequest(page, '**/api/rpc/event/update')
  await page.getByLabel('Title').fill('Tech Summit 2027')
  await save.click()
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  await expect(publish).toBeDisabled()
  await shot('publish-waits-for-save')
  releaseSave()
  await expect(page.getByText('Event saved.')).toBeVisible()

  const releasePublish = await holdRequest(page, '**/api/rpc/event/changeStatus')
  await publish.click()
  await expect(save).toBeDisabled()
  await shot('save-waits-for-publish')
  releasePublish()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  await expect(save).toBeEnabled()
})

/** Holds the next request to `url` until the returned function is called. */
async function holdRequest(page: Page, url: string) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    url,
    async (route) => {
      await released
      await route.continue()
    },
    { times: 1 },
  )
  return release
}
