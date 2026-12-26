import type { Page } from '@playwright/test'
import { redPng } from '@venuta/core/testing'
import {
  addTicketType,
  createEvent,
  createOrg,
  eventWithFreeTicketTypes,
  publishEvent,
  signInPage,
} from './arrange'
import { chooseTickets, panel } from './buying'
import { expect, test } from './fixtures'
import {
  blue,
  boxOf,
  colorsAt,
  cropper,
  expectColors,
  frame,
  green,
  pick,
  pickerOf,
  quadrants,
  red,
  removeOf,
  savedImage,
  transparentLogo,
  withoutWebp,
  yellow,
} from './image-picker'
import { fitsViewport, settled } from './layout'
import { gotoHydrated, holdRequest } from './session'
import { screenshots } from './shots'

const desktop = { width: 1280, height: 900 }
const colors = [red, green, blue, yellow]
const bannerGroup = (page: Page) => pickerOf(page, 'Banner')
const banner = (page: Page) => page.getByRole('img', { name: 'Banner of Tech Summit' })
const zoom = (page: Page) => cropper(page).getByRole('slider', { name: 'Zoom' })
const frontTicket = (page: Page) =>
  page.locator('main [data-slot=ticket-stack]').first().locator('[data-position="0"]')

/** Points in both the image and the blurred edges, away from where two colours meet. */
const spread = [0.05, 0.15, 0.3, 0.7, 0.85, 0.95].flatMap((y) =>
  [0.05, 0.15, 0.3, 0.7, 0.85, 0.95].map((x) => [x, y] as const),
)

/** Applies the open crop, and checks the saved banner is what its frame showed. */
async function applyAsShown(page: Page, type = 'image/webp') {
  const shown = await colorsAt(page, await frame(page).screenshot(), spread)
  const response = page.waitForResponse('**/api/rpc/event/setImage')
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await response
  await expect(cropper(page)).toHaveCount(0)
  const saved = await savedImage(banner(page))
  expect(saved).toMatchObject({ type, width: 1280, height: 1280 })
  expectColors((await colorsAt(page, saved.bytes, spread)).colors, shown.colors)
  return saved
}

test('an owner fits a portrait and then a wide banner by zooming out, and removes it', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)

  await pick(bannerGroup(page), 'Add', 'portrait.png', await quadrants(page, colors, [800, 1600]))
  const square = await boxOf(frame(page))
  expect(square.width).toBeCloseTo(square.height, 0)
  await expect(cropper(page)).toContainText('100%')
  await zoom(page).press('Home')
  await expect(cropper(page)).toContainText('50%')
  await shot('portrait-zoomed-out')
  const portrait = await applyAsShown(page)
  // The image's own corners, at a quarter and three quarters of the square's width.
  const portraitCorners = [
    [0.27, 0.02],
    [0.73, 0.02],
    [0.27, 0.98],
    [0.73, 0.98],
  ] as const
  expectColors((await colorsAt(page, portrait.bytes, portraitCorners)).colors, colors)
  await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0)
  await shot('portrait-saved')

  await pick(bannerGroup(page), 'Replace', 'wide.png', await quadrants(page, colors, [1600, 800]))
  await zoom(page).press('Home')
  // Moved to the top of the square, with all the blur below it.
  for (let press = 0; press < 150; press++) await frame(page).press('ArrowUp')
  await shot('wide-zoomed-out')
  const wide = await applyAsShown(page)
  const wideCorners = [
    [0.02, 0.02],
    [0.98, 0.02],
    [0.02, 0.48],
    [0.98, 0.48],
  ] as const
  expectColors((await colorsAt(page, wide.bytes, wideCorners)).colors, colors)

  await pick(bannerGroup(page), 'Replace', 'wide.png', await quadrants(page, colors, [1600, 800]))
  await applyAsShown(page)

  await removeOf(bannerGroup(page)).click()
  await expect(banner(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible()
  await shot('removed')
})

/** Points around the zoomed-out `transparentLogo`, and one beside it, level with its disc. */
const aroundLogo = [
  [0.02, 0.02],
  [0.5, 0.2],
  [0.98, 0.98],
  [0.01, 0.5],
] as const
const onLogo = [[0.125, 0.5]] as const
const lightGrey = [212, 212, 212]

for (const [color, ink] of [
  ['black', [0, 0, 0]],
  ['white', [255, 255, 255]],
] as const) {
  test(`a transparent ${color} logo stays transparent, and the ticket's look shows through it`, async ({
    page,
  }) => {
    const owner = await signInPage(page, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, { title: 'Tech Summit' })
    await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
    const shot = screenshots(page)
    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)

    await pick(bannerGroup(page), 'Add', 'logo.png', await transparentLogo(page, color))
    await zoom(page).press('Home')
    await expect(cropper(page)).toContainText('25%')
    const cropped = await frame(page).screenshot()
    expectColors(
      (await colorsAt(page, cropped, aroundLogo)).colors,
      aroundLogo.map(() => lightGrey),
    )
    expectColors((await colorsAt(page, cropped, onLogo)).colors, [[...ink]])
    await shot('logo-cropper')

    await cropper(page).getByRole('button', { name: 'Apply' }).click()
    await expect(cropper(page)).toHaveCount(0)
    const saved = await savedImage(banner(page))
    expect(saved).toMatchObject({ type: 'image/webp', width: 1280, height: 1280 })
    expect((await colorsAt(page, saved.bytes, aroundLogo)).opacity).toEqual([0, 0, 0, 0])
    const logo = await colorsAt(page, saved.bytes, onLogo)
    expect(logo.opacity).toEqual([255])
    expectColors(logo.colors, [[...ink]])
    // Off the image, which it would cover with Replace.
    await page.mouse.move(0, 0)
    await settled(page)
    const preview = await colorsAt(page, await banner(page).screenshot(), [[0.5, 0.2]])
    expectColors(preview.colors, [lightGrey])
    await shot('logo-saved')

    await publishEvent(owner, org, slug)
    await page.setViewportSize(desktop)
    await gotoHydrated(page, `/events/${slug}`)
    const image = frontTicket(page).locator('img')
    await expect
      .poll(() => image.evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth))
      .toBe(1280)
    await settled(page)
    const withLogo = await colorsAt(page, await image.screenshot(), aroundLogo)
    await shot('logo-on-ticket')
    const { x, y, width, height } = await boxOf(image)
    await image.evaluate((img) => {
      img.style.visibility = 'hidden'
    })
    const look = await page.screenshot({ clip: { x, y, width, height } })
    expectColors(withLogo.colors, (await colorsAt(page, look, aroundLogo)).colors)
  })
}

test('a browser that can only save a transparent logo as a JPEG puts light grey behind it', async ({
  page,
}) => {
  await withoutWebp(page)
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)

  await pick(bannerGroup(page), 'Add', 'logo.png', await transparentLogo(page, 'black'))
  await zoom(page).press('Home')
  const saved = await applyAsShown(page, 'image/jpeg')
  expectColors(
    (await colorsAt(page, saved.bytes, aroundLogo)).colors,
    aroundLogo.map(() => lightGrey),
  )
  await shot('logo-as-jpeg')
})

for (const { uploaded, cover, framed } of [
  { uploaded: 'nothing', cover: undefined, framed: false },
  { uploaded: 'only a cover', cover: redPng, framed: false },
  { uploaded: 'only a banner', cover: undefined, framed: true },
  { uploaded: 'a cover and a banner', cover: redPng, framed: true },
]) {
  test(`the Event page with ${uploaded}`, async ({ page, request }) => {
    const image = framed ? await quadrants(page, colors, [1200, 1200]) : undefined
    const slug = await eventWithFreeTicketTypes(request, { cover, banner: image })
    const shot = screenshots(page)
    await page.setViewportSize(desktop)
    await gotoHydrated(page, `/events/${slug}`)

    await expect(page.locator('[data-slot=cover-glow]')).toHaveCount(cover ? 1 : 0)
    await expect(banner(page)).toHaveCount(framed ? 1 : 0)
    const ticket = await boxOf(frontTicket(page).locator('[data-slot=ticket]'))
    const day = await boxOf(frontTicket(page).getByText('20', { exact: true }))
    const month = await boxOf(frontTicket(page).getByText('May', { exact: true }))
    if (framed) {
      const shown = await boxOf(frontTicket(page).locator('img'))
      expect(shown.width).toBeCloseTo(shown.height, 0)
      expect(day.y).toBeGreaterThanOrEqual(shown.y + shown.height - 1)
      expect(month.y).toBeCloseTo(day.y, 0)
      expect(day.height).toBeLessThan(ticket.width / 4)
    } else {
      expect(month.y).toBeGreaterThan(day.y)
      expect(day.height).toBeGreaterThan(ticket.width / 3)
    }
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await shot(colorScheme)
    }
  })
}

test('the ticket keeps its size while its banner loads', async ({ page, request }) => {
  const slug = await eventWithFreeTicketTypes(request, { banner: redPng })
  await page.setViewportSize(desktop)
  const release = await holdRequest(page, '**/banner/**')
  // Not `gotoHydrated`: the page's load event waits for the banner.
  await page.goto(`/events/${slug}`, { waitUntil: 'commit' })
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  const parts = [
    frontTicket(page).locator('[data-slot=ticket]'),
    frontTicket(page).locator('img'),
    frontTicket(page).getByText('20', { exact: true }),
  ]
  await page.evaluate(() => document.fonts.ready)
  const loaded = () =>
    parts[1]?.evaluate((image) => image instanceof HTMLImageElement && image.naturalWidth > 0)
  expect(await loaded()).toBe(false)
  const before = await Promise.all(parts.map(boxOf))

  release()

  await expect.poll(loaded).toBe(true)
  expect(await Promise.all(parts.map(boxOf))).toEqual(before)
})

test('the banner stays on the small ticket of the phone buying steps', async ({
  page,
  request,
}) => {
  const image = await quadrants(page, colors, [1200, 1200])
  const slug = await eventWithFreeTicketTypes(request, { banner: image })
  const shot = screenshots(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, `/events/${slug}`)
  await expect(banner(page)).toHaveCount(1)
  await fitsViewport(page)
  await shot('page')

  await page.locator('[data-slot=ticket-bar]').getByRole('button').click()
  await expect(panel(page)).toBeVisible()
  await chooseTickets(page, 'VIP', 2)
  await settled(page)
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('img', { name: 'Banner of Tech Summit' })).toHaveCount(1)
  await fitsViewport(page)
  await shot('sheet')
})
