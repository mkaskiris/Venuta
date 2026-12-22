import {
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

test('an owner can read and edit Events at desktop and phone widths', async ({ page, request }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  const title = 'Product Leaders Breakfast'
  const slug = await createEvent(owner, org, { title, capacity: 12 })
  await publishEvent(owner, org, slug)
  await register(await signedInPerson(request, 'Ada Green'), slug)
  await arrangePendingCheckout(await signedInPerson(request, 'Pia Martin'), slug, 2500)
  await registerAsSold(await signedInPerson(request, 'Sam Ellis'), slug, {
    status: 'active',
    priceCents: 2500,
  })
  await createEvent(owner, org, { title: 'Design Assembly' })
  const cancelled = await createEvent(owner, org, { title: 'Founders Forum' })
  await publishEvent(owner, org, cancelled)
  await cancelEvent(owner, org, cancelled)

  const shot = screenshots(page, { fullPage: true })
  async function capture(screen: string) {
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
  await capture('overview')

  await gotoHydrated(page, `${events}/${slug}/details`)
  await expect(page.getByLabel('Title')).toHaveValue(title)
  await capture('details')

  await gotoHydrated(page, `${events}/${slug}/attendees`)
  await expect(page.getByRole('row', { name: /Sam Ellis/ })).toContainText('Paid')
  await expect(page.getByRole('row', { name: /Pia Martin/ })).toContainText('Payment pending')
  await capture('attendees')
})
