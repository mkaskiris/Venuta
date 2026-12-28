import { shortCodeOf } from '@venuta/core'
import {
  arrangePendingCheckout,
  createEvent,
  createOrg,
  endEvent,
  publishEvent,
  publishedEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { choose } from './menu'
import { gotoHydrated, holdRequest, reloadHydrated } from './session'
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

  await page.getByRole('link', { name: 'View public page', exact: true }).click()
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
  // A code that also reads as a number: 1E5 is 100000.
  const withCode = await request.get(`/events/an-old-title-${shortCodeOf(slug)}?code=1E5`, {
    maxRedirects: 0,
  })
  expect(withCode.status()).toBe(301)
  expect(withCode.headers().location).toMatch(new RegExp(`/events/${slug}\\?code=1E5$`))
  await visitor.goto(`/events/${shortCodeOf(slug)}`)
  await expect(visitor).toHaveURL(new RegExp(`/events/${slug}$`))

  await page.getByRole('link', { name: 'Manage' }).click()
  await choose(page, 'Tech Summit', 'Move to Draft')
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'View public page', exact: true })).toHaveCount(0)
  await shot('back-to-draft')

  await reloadHydrated(visitor)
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
  await arrangePendingCheckout(buyer, slug, 12100)
  const shot = screenshots(page)
  const row = page.getByRole('row', { name: /Pia Pending/ })
  const published = page.locator('main > header').getByText('Published', { exact: true })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(row).toContainText('Payment pending')
  await row.scrollIntoViewIfNeeded()
  await shot('payment-pending')

  await choose(page, 'Tech Summit', 'Move to Draft')
  const refusal = page.getByText(
    "People are registered for this Event, so it can't go back to Draft.",
  )
  await expect(refusal).toBeVisible()
  await expect(published).toBeVisible()
  await refusal.scrollIntoViewIfNeeded()
  await shot('back-to-draft-refused')
  await reloadHydrated(page)
  await expect(published).toBeVisible()
  await choose(page, 'Tech Summit', 'Move to Draft')
  await expect(refusal).toBeVisible()

  // Cancelling is still open, and leaves nothing of the refusal behind.
  await choose(page, 'Tech Summit', 'Cancel Event')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel Event' }).click()
  await expect(page.locator('main > header').getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(refusal).toHaveCount(0)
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

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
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

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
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
