import type { APIRequestContext, Page } from '@playwright/test'
import {
  addTicketType,
  arrangePendingCheckout,
  cancelEvent,
  createEvent,
  createOrg,
  publishEvent,
  register,
  registerAsSold,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const title = 'Product Leaders Breakfast'

/** A Published Event with a free, a pending and a paid Registration. */
async function arrangeEvent(page: Page, request: APIRequestContext) {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const slug = await createEvent(owner, org, { title, capacity: 12 })
  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada Green'), slug)
  await arrangePendingCheckout(await signedInPerson(request, 'Pia Martin'), slug, 2500)
  await registerAsSold(await signedInPerson(request, 'Sam Ellis'), slug, {
    status: 'active',
    priceCents: 2500,
  })
  return { owner, org, slug }
}

/** Captures a screen at both widths in both colour schemes, checking that it never overflows. */
function capturing(page: Page) {
  const shot = screenshots(page, { fullPage: true })
  return async (screen: string) => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        // Buttons transition their colours when the scheme flips; the still waits them out.
        await page.evaluate(async () => {
          await document.fonts.ready
          await Promise.all(document.getAnimations().map((a) => a.finished))
        })
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        )
        await shot(`${screen}-${width}-${colorScheme}`)
      }
    }
  }
}

test('an owner can read and edit Events at desktop and phone widths', async ({ page, request }) => {
  const { owner, org, slug } = await arrangeEvent(page, request)
  await createEvent(owner, org, { title: 'Design Assembly' })
  const cancelled = await createEvent(owner, org, { title: 'Founders Forum' })
  await publishEvent(owner, org, cancelled)
  await cancelEvent(owner, org, cancelled)
  const capture = capturing(page)

  const events = `/orgs/${org.slug}/events`
  await gotoHydrated(page, events)
  for (const [name, status] of [
    [title, 'Published'],
    ['Design Assembly', 'Draft'],
    ['Founders Forum', 'Cancelled'],
  ] as const) {
    const item = page.getByRole('listitem').filter({ has: page.getByRole('link', { name }) })
    await expect(item).toContainText('May 20, 2099')
    await expect(item).toContainText(status)
  }
  await capture('list')

  await page.getByRole('link', { name: 'New Event' }).click()
  await expect(page.getByRole('button', { name: 'Next' })).toBeVisible()
  await capture('new')

  await gotoHydrated(page, `${events}/${slug}`)
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('May 20, 2099')
  await expect(page.getByRole('main')).toContainText('Megaron')
  await expect(page.getByRole('term').first()).toBeVisible()
  await capture('detail')
})

test('an owner can edit an Event and read its attendees at desktop and phone widths', async ({
  page,
  request,
}) => {
  const { org, slug } = await arrangeEvent(page, request)
  const capture = capturing(page)
  const events = `/orgs/${org.slug}/events`

  await gotoHydrated(page, `${events}/${slug}/details`)
  await expect(page.getByLabel('Title')).toHaveValue(title)
  await capture('details')

  await gotoHydrated(page, `${events}/${slug}/attendees`)
  await expect(page.getByRole('row', { name: /Sam Ellis/ })).toContainText('Paid')
  await expect(page.getByRole('row', { name: /Pia Martin/ })).toContainText('Payment pending')
  await capture('attendees')
})

test('an owner can read a Draft, a Cancelled Event and Ticket Types with long names at desktop and phone widths', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await arrangeEvent(page, request)
  await addTicketType(owner, org, slug, {
    name: 'Early bird with breakfast and workshops',
    priceCents: 0,
    vatRateBp: 0,
    capacity: 5,
  })
  const draft = await createEvent(owner, org, { title: `Design Assembly ${'a'.repeat(100)}` })
  const cancelled = await createEvent(owner, org, { title: 'Founders Forum' })
  await publishEvent(owner, org, cancelled)
  await cancelEvent(owner, org, cancelled)
  const capture = capturing(page)
  const events = `/orgs/${org.slug}/events`

  await gotoHydrated(page, `${events}/${slug}/tickets`)
  await expect(page.getByText('0 of 5 taken')).toBeVisible()
  await capture('tickets')

  await gotoHydrated(page, `${events}/${draft}`)
  await expect(page.getByText('This Event is ready to publish.')).toBeVisible()
  await capture('draft')

  await gotoHydrated(page, `${events}/${cancelled}`)
  await expect(page.getByText("This Event was cancelled, so it can't be edited.")).toBeVisible()
  await capture('cancelled')
})
