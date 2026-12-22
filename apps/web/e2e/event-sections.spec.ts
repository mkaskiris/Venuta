import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addMember,
  createEvent,
  createOrg,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated, holdRequest } from './session'
import { screenshots } from './shots'

const sections = (page: Page) => page.getByRole('navigation', { name: 'Event sections' })
const tab = (page: Page, name: string) => sections(page).getByRole('link', { name, exact: true })
const back = (page: Page) => page.getByRole('link', { name: 'Back to Events' })

test('an owner moves between the sections of an Event, each at its own URL', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const url = `/orgs/${org.slug}/events/${slug}`
  const shot = screenshots(page)

  await gotoHydrated(page, url)
  await expect(page.getByRole('main')).toContainText('May 20, 2099')
  await expect(page.getByRole('main')).toContainText('Megaron')
  await expect(sections(page).getByRole('link')).toHaveText([
    'Overview',
    'Event',
    'Tickets',
    'Attendees',
  ])
  await expect(sections(page).getByRole('button')).toHaveCount(0)
  await shot('overview')

  for (const { name, path, current, shows } of [
    { name: 'Event', path: '/details', current: ['Event', 'Details'], shows: 'Event details' },
    { name: 'Media', path: '/media', current: ['Event', 'Media'], shows: 'Media' },
    { name: 'Tickets', path: '/tickets', current: ['Tickets'], shows: 'Ticket types' },
    { name: 'Attendees', path: '/attendees', current: ['Attendees'], shows: 'Attendees' },
    { name: 'Overview', path: '', current: ['Overview'], shows: 'Tech Summit' },
  ]) {
    await tab(page, name).click()
    await expect(page).toHaveURL(`${url}${path}`)
    await expect(page.getByRole('heading', { name: shows, exact: true })).toBeVisible()
    await expect(sections(page).locator('a[aria-current]')).toHaveText(current)
    await expect(page.getByRole('heading', { name: 'Tech Summit' })).toHaveCount(1)
    await expect(page.getByText('Published', { exact: true })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Move to Draft' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cancel Event' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'View public page' })).toBeVisible()
    await expect(back(page)).toBeVisible()
    if (name === 'Media') await shot('media')
  }

  await page.goBack()
  await expect(page).toHaveURL(`${url}/attendees`)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Attendees' })).toBeVisible()

  // A link pasted from before a rename keeps its section.
  await gotoHydrated(page, `/orgs/${org.slug}/events/an-old-title-${shortCodeOf(slug)}/tickets`)
  await expect(page).toHaveURL(`${url}/tickets`)
  await expect(page.getByRole('heading', { name: 'Ticket types' })).toBeVisible()

  await gotoHydrated(page, `${url}/no-such-section`)
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('an owner picks a section from a sheet and returns to Events', async ({ page }) => {
    const owner = await signInPage(page, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, { title: 'Tech Summit' })
    const url = `/orgs/${org.slug}/events/${slug}`
    const shot = screenshots(page)
    const trigger = sections(page).getByRole('button', { name: 'Event sections' })
    const sheet = page.getByRole('dialog', { name: 'Event sections' })
    const settled = () =>
      sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))

    await gotoHydrated(page, `${url}/details`)
    await expect(trigger).toContainText('Details')
    await expect(sections(page).getByRole('link')).toHaveCount(0)
    await fitsViewport(page)
    await shot('button')

    await trigger.click()
    await expect(sheet.getByRole('link')).toHaveText([
      'Overview',
      'Details',
      'Media',
      'Tickets',
      'Attendees',
    ])
    await expect(sheet.getByText('Event', { exact: true })).toBeVisible()
    await expect(sheet.locator('a[aria-current=page]')).toHaveText('Details')
    await settled()
    const box = await sheet.boundingBox()
    expect(box).toMatchObject({ x: 0, width: 390 })
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(844, 0)
    await shot('sheet')

    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await trigger.click()
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toHaveCount(0)
    await expect(page).toHaveURL(`${url}/details`)

    await trigger.click()
    await sheet.getByRole('link', { name: 'Tickets' }).click()
    await expect(page).toHaveURL(`${url}/tickets`)
    await expect(sheet).toHaveCount(0)
    await expect(trigger).toContainText('Tickets')
    await shot('tickets')

    await trigger.click()
    await expect(sheet).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(`${url}/details`)
    await expect(sheet).toHaveCount(0)

    for (const path of ['', '/details', '/media', '/tickets', '/attendees']) {
      await gotoHydrated(page, `${url}${path}`)
      await expect(back(page)).toBeInViewport()
      await expect(trigger).toBeVisible()
      await fitsViewport(page)
    }
    await back(page).click()
    await expect(page).toHaveURL(`/orgs/${org.slug}/events`)
    await page.getByRole('link', { name: 'Tech Summit' }).click()
    await expect(page).toHaveURL(url)
    await expect(trigger).toContainText('Overview')
  })
})

test('staff see every section read-only and still check attendees in', async ({
  page,
  request,
}) => {
  const staff = await signInPage(page, 'Sam Staff')
  // The owner and then the attendee share `request`'s cookies, so the owner finishes first.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  await register(await signedInPerson(request, 'Ada Attendee'), slug)
  const shot = screenshots(page)
  const notice = page.getByText('Only owners and admins can change this Event.')
  const main = page.getByRole('main')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await expect(main).toContainText('Megaron')
  await expect(main.getByRole('button')).toHaveCount(0)

  await tab(page, 'Event').click()
  await expect(notice).toBeVisible()
  await expect(main.getByRole('textbox')).toHaveCount(0)
  await expect(main.getByRole('button')).toHaveCount(0)

  await tab(page, 'Media').click()
  await expect(page.getByRole('heading', { name: 'Media' })).toBeVisible()
  await expect(notice).toBeVisible()
  await expect(main.getByRole('button')).toHaveCount(0)
  await shot('media-read-only')

  await tab(page, 'Tickets').click()
  await expect(page.getByRole('heading', { name: 'Ticket types' })).toBeVisible()
  await expect(main.getByRole('button')).toHaveCount(0)

  await tab(page, 'Attendees').click()
  await page.getByRole('button', { name: 'Check in Ada Attendee' }).click()
  await expect(page.getByRole('status')).toHaveText('1 of 1 checked in')
  await expect(page.getByRole('button', { name: /^(Cancel|Move)/ })).toHaveCount(0)
})

test('a save that lands after its form was left keeps the section and refills a form opened since', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const title = page.getByLabel('Title')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  const releaseFirst = await holdRequest(page, '**/api/rpc/event/update')
  await title.fill('Tech Summit 2027')
  await page.getByRole('button', { name: 'Save' }).click()
  await tab(page, 'Tickets').click()
  await expect(page.getByRole('heading', { name: 'Ticket types' })).toBeVisible()
  releaseFirst()
  await expect(page.getByRole('heading', { name: 'Tech Summit 2027' })).toBeVisible()
  await expect(page).toHaveURL(/\/tech-summit-2027-[a-z2-9]{8}\/tickets$/)

  await tab(page, 'Event').click()
  const releaseSecond = await holdRequest(page, '**/api/rpc/event/update')
  await title.fill('Tech Summit 2028')
  await page.getByRole('button', { name: 'Save' }).click()
  await tab(page, 'Tickets').click()
  await tab(page, 'Event').click()
  // Typed over the values from before the save, which saving would bring back.
  await page.getByLabel('Description').fill('Talks and workshops.')
  releaseSecond()
  await expect(title).toHaveValue('Tech Summit 2028')
  await page.getByLabel('Description').fill('Talks and workshops.')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tech Summit 2028' })).toBeVisible()
  await shot('saved')
})
