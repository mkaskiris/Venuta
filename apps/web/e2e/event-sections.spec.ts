import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addMember,
  createEvent,
  createOrg,
  publishEvent,
  register,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { choose, menuOf } from './menu'
import { gotoHydrated, holdRequest, reloadHydrated } from './session'
import { screenshots } from './shots'

const sections = (page: Page) => page.getByRole('navigation', { name: 'Event sections' })
const tab = (page: Page, name: string) => sections(page).getByRole('link', { name, exact: true })
const header = (page: Page) => page.locator('main > header')
const back = (page: Page) => page.getByRole('link', { name: 'Back to Events' })

test('an owner moves between the sections of an Event, each at its own URL', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const url = `/orgs/${org.slug}/events/${slug}`
  const shot = screenshots(page)

  await gotoHydrated(page, url)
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
    { name: 'Speakers', path: '/speakers', current: ['Event', 'Speakers'], shows: 'Speakers' },
    { name: 'Agenda', path: '/agenda', current: ['Event', 'Agenda'], shows: 'Agenda' },
    {
      name: 'Tickets',
      path: '/tickets',
      current: ['Tickets', 'Ticket types'],
      shows: 'Ticket types',
    },
    {
      name: 'Questions',
      path: '/questions',
      current: ['Tickets', 'Questions'],
      shows: 'Questions',
    },
    {
      name: 'Promo codes',
      path: '/promo-codes',
      current: ['Tickets', 'Promo codes'],
      shows: 'Promo codes',
    },
    { name: 'Attendees', path: '/attendees', current: ['Attendees'], shows: 'Attendees' },
    { name: 'Overview', path: '', current: ['Overview'], shows: 'Check-in is open' },
  ]) {
    await tab(page, name).click()
    await expect(page).toHaveURL(`${url}${path}`)
    await expect(page.getByRole('heading', { name: shows, exact: true })).toBeVisible()
    await expect(sections(page).locator('a[aria-current]')).toHaveText(current)
    await expect(page.getByRole('heading', { name: 'Tech Summit' })).toHaveCount(1)
    await expect(page.getByText('Published', { exact: true })).toHaveCount(1)
    await expect(header(page).locator('[data-slot=date-tile]')).toHaveText('20May')
    await expect(page.getByRole('main').getByText(/May 20, 2099/)).toHaveCount(1)
    await expect(header(page).getByText('Megaron')).toHaveCount(1)
    await expect(menuOf(header(page), 'Tech Summit')).toBeVisible()
    await expect(page.getByText(/^(Move to Draft|Cancel Event)$/)).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'View public page', exact: true })).toBeVisible()
    await expect(back(page)).toBeVisible()
    if (name === 'Media') await shot('media')
  }

  await page.goBack()
  await expect(page).toHaveURL(`${url}/attendees`)
  await reloadHydrated(page)
  await expect(page.getByRole('heading', { name: 'Attendees' })).toBeVisible()

  // A link pasted from before a rename keeps its section.
  await gotoHydrated(page, `/orgs/${org.slug}/events/an-old-title-${shortCodeOf(slug)}/tickets`)
  await expect(page).toHaveURL(`${url}/tickets`)
  await expect(page.getByRole('heading', { name: 'Ticket types' })).toBeVisible()

  await gotoHydrated(page, `${url}/no-such-section`)
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
})

test('an owner of a Draft can preview and publish it from every section, and sees why it is refused', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const publish = page.getByRole('button', { name: 'Publish', exact: true })
  const refusal = page.locator('main > header + [role=alert]')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  for (const [name, section = name] of [
    ['Overview'],
    ['Event', 'Details'],
    ['Media'],
    ['Speakers'],
    ['Agenda'],
    ['Tickets', 'Ticket types'],
    ['Questions'],
    ['Promo codes'],
    ['Attendees'],
  ] as const) {
    await tab(page, name).click()
    await expect(sections(page).locator('a[aria-current]').last()).toHaveText(section)
    await expect(publish).toHaveCount(1)
    await expect(header(page).getByRole('link', { name: 'Preview', exact: true })).toBeVisible()
    await expect(header(page)).toContainText('Only Members can see a Draft.')
    await expect(menuOf(page, 'Tech Summit')).toHaveCount(0)
  }

  await renameEvent(owner, org, slug, 'Tech Summit by Ada')
  await publish.click()
  await expect(refusal).toContainText('This Event changed since you opened it.')
  await shot('refused')
  await refusal.getByRole('button', { name: 'Reload' }).click()
  await expect(refusal).toHaveCount(0)
  await publish.click()
  await expect(menuOf(page, 'Tech Summit by Ada')).toBeVisible()
})

test('an owner works the menu of an Event by keyboard and keeps their place', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const shot = screenshots(page)
  const more = menuOf(page, 'Tech Summit')
  const item = (name: string) => page.getByRole('menuitem', { name })
  const dialog = page.getByRole('alertdialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)
  await more.press('Enter')
  await expect(item('Move to Draft')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(item('Cancel Event')).toBeFocused()
  await shot('menu')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(more).toBeFocused()

  for (const close of ['Escape', 'Enter']) {
    await page.keyboard.press('Enter')
    await expect(item('Move to Draft')).toBeFocused()
    await page.keyboard.press('End')
    await expect(item('Cancel Event')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog.getByRole('button', { name: 'Keep Event' })).toBeFocused()
    await page.keyboard.press(close)
    await expect(dialog).toHaveCount(0)
    await expect(more).toBeFocused()
  }

  // A refusal shows below the header, and the focus is still on the button.
  await renameEvent(owner, org, slug, 'Tech Summit by Ada')
  const release = await holdRequest(page, '**/api/rpc/event/changeStatus')
  await page.keyboard.press('Enter')
  await expect(item('Move to Draft')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Moving to Draft…' })).toBeFocused()
  release()
  await expect(page.locator('main > header + [role=alert]')).toContainText('Reload')
  await expect(more).toBeFocused()

  // With the mouse too, and the page takes clicks again afterwards.
  await choose(page, 'Tech Summit', 'Cancel Event')
  await dialog.getByRole('button', { name: 'Keep Event' }).click()
  await expect(more).toBeFocused()
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(page.getByRole('heading', { name: 'Tech Summit by Ada' })).toBeVisible()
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
    const sheetSettled = () =>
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
      'Speakers',
      'Agenda',
      'Ticket types',
      'Questions',
      'Promo codes',
      'Attendees',
    ])
    await expect(sheet.getByText('Event', { exact: true })).toBeVisible()
    await expect(sheet.locator('a[aria-current=page]')).toHaveText('Details')
    await sheetSettled()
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
    await sheet.getByRole('link', { name: 'Ticket types' }).click()
    await expect(page).toHaveURL(`${url}/tickets`)
    await expect(sheet).toHaveCount(0)
    await expect(trigger).toContainText('Ticket types')
    await shot('tickets')

    await trigger.click()
    await expect(sheet).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(`${url}/details`)
    await expect(sheet).toHaveCount(0)

    for (const path of [
      '',
      '/details',
      '/media',
      '/speakers',
      '/agenda',
      '/tickets',
      '/questions',
      '/promo-codes',
      '/attendees',
    ]) {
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

test('unsaved details survive a visit to another section, and what is typed during a save survives it', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const other = await createEvent(owner, org, { title: 'Design Assembly' })
  const shot = screenshots(page)
  const title = page.getByLabel('Title')
  const description = page.getByLabel('Description')
  const save = page.getByRole('button', { name: 'Save' })
  const savedNote = page.getByText('Event saved.')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await title.fill('')
  await description.fill('Talks and workshops.')
  await save.click()
  await expect(title).toHaveAttribute('aria-invalid', 'true')
  await tab(page, 'Tickets').click()
  await expect(page.getByRole('heading', { name: 'Ticket types' })).toBeVisible()
  await tab(page, 'Event').click()
  await expect(title).toHaveValue('')
  await expect(description).toHaveValue('Talks and workshops.')
  await shot('draft-kept')

  await title.fill('Tech Summit 2027')
  const release = await holdRequest(page, '**/api/rpc/event/update')
  await save.click()
  await tab(page, 'Tickets').click()
  await tab(page, 'Event').click()
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  await description.fill('Talks, workshops and dinner.')
  await tab(page, 'Tickets').click()
  release()
  await expect(page.getByRole('heading', { name: 'Tech Summit 2027' })).toBeVisible()
  await expect(page).toHaveURL(/\/tech-summit-2027-[a-z2-9]{8}\/tickets$/)

  await tab(page, 'Event').click()
  await expect(title).toHaveValue('Tech Summit 2027')
  await expect(description).toHaveValue('Talks, workshops and dinner.')
  // The first save landed without the dinner, so nothing may claim this draft is saved.
  await expect(save).toBeEnabled()
  await expect(savedNote).toHaveCount(0)
  const saved = page.waitForResponse('**/api/rpc/event/update')
  await save.click()
  expect((await saved).ok()).toBe(true)
  await expect(savedNote).toBeVisible()
  await shot('saved')

  // Straight from one Event to another, as a jump through the browser's history goes.
  await description.fill('Only for Tech Summit.')
  await expect(savedNote).toHaveCount(0)
  await page.evaluate((url) => {
    history.pushState(null, '', url)
    dispatchEvent(new PopStateEvent('popstate'))
  }, `/orgs/${org.slug}/events/${other}/details`)
  await expect(title).toHaveValue('Design Assembly')
  await expect(description).toHaveValue('')
})

test('a refused save shows in the section the owner moved to and keeps the draft until Reload', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const description = page.getByLabel('Description')
  const refusal = page.getByRole('main').getByRole('alert')
  const conflict = 'This Event changed since you opened it. Reload to see the latest version.'

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await renameEvent(owner, org, slug, 'Tech Summit by Ada')
  await description.fill('Talks and workshops.')
  const release = await holdRequest(page, '**/api/rpc/event/update')
  await page.getByRole('button', { name: 'Save' }).click()
  await tab(page, 'Media').click()
  await expect(page.getByRole('heading', { name: 'Media' })).toBeVisible()
  release()
  await expect(refusal).toContainText("Your changes to the Event details weren't saved.")
  await expect(refusal).toContainText(conflict)
  await shot('refused-in-media')

  await tab(page, 'Details').click()
  await expect(refusal).toHaveCount(1)
  await expect(refusal).toContainText(conflict)
  await expect(description).toHaveValue('Talks and workshops.')
  await shot('refused-in-details')

  await tab(page, 'Tickets').click()
  await refusal.getByRole('button', { name: 'Reload' }).click()
  await expect(refusal).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Tech Summit by Ada' })).toBeVisible()
  await tab(page, 'Event').click()
  await expect(page.getByLabel('Title')).toHaveValue('Tech Summit by Ada')
  await expect(description).toHaveValue('')
  await description.fill('Talks and workshops.')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
})
