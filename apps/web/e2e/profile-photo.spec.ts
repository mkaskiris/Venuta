import type { Page } from '@playwright/test'
import { gif, images, pngClaiming } from '@venuta/core/testing'
import { signInPage } from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport, layoutShots } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const red = [200, 40, 60]
const green = [40, 160, 90]
const blue = [40, 90, 200]
const yellow = [240, 200, 60]

/** A 1600×1200 PNG in four quadrants, `colors` left to right and top to bottom, with a white disc in the middle. */
async function quadrants(page: Page, colors = [red, green, blue, yellow]) {
  const base64 = await page.evaluate(
    async ([width, height, fills]) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No 2D canvas')
      for (const [index, [r, g, b]] of fills.entries()) {
        context.fillStyle = `rgb(${r} ${g} ${b})`
        const [column, row] = [index % 2, Math.floor(index / 2)]
        context.fillRect((column * width) / 2, (row * height) / 2, width / 2, height / 2)
      }
      context.fillStyle = 'white'
      context.arc(width / 2, height / 2, 200, 0, Math.PI * 2)
      context.fill()
      return canvas.toDataURL('image/png').split(',')[1] ?? ''
    },
    [1600, 1200, colors] as const,
  )
  return Buffer.from(base64, 'base64')
}

const photoGroup = (page: Page) => page.getByRole('group', { name: 'Photo' })
const preview = (page: Page) => photoGroup(page).locator('[data-slot=avatar] img')
const cropper = (page: Page) => page.getByRole('dialog', { name: 'Crop image' })
const frame = (page: Page) => cropper(page).getByRole('application')
const zoom = (page: Page) => cropper(page).getByRole('slider', { name: 'Zoom' })

async function pick(page: Page, button: 'Upload' | 'Replace', name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser')
  await photoGroup(page).getByRole('button', { name: button }).click()
  await (await chooser).setFiles({ name, mimeType: 'image/png', buffer })
}

async function boxOf(locator: ReturnType<typeof frame>) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not on screen')
  return box
}

/** Where the picked image is drawn, behind the frame. */
const imageBox = (page: Page) => boxOf(cropper(page).locator('img'))

/** The saved photo's type, size, and colours near its four corners. */
async function savedPhoto(page: Page) {
  const src = await preview(page).getAttribute('src')
  const response = await page.request.get(src ?? '')
  const bytes = (await response.body()).toString('base64')
  const type = response.headers()['content-type']
  const drawn = await page.evaluate(async (base64) => {
    const blob = new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))])
    const bitmap = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No 2D canvas')
    context.drawImage(bitmap, 0, 0)
    const near = [20, bitmap.width - 20]
    const corners = near.flatMap((y) =>
      near.map((x) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]),
    )
    return { width: bitmap.width, height: bitmap.height, corners }
  }, bytes)
  return { type, ...drawn }
}

/** WebP is lossy, so colours only come close. */
function expectColors(actual: number[][], expected: number[][]) {
  const off = actual.flatMap((color, i) =>
    color.map((c, j) => Math.abs(c - (expected[i]?.[j] ?? 0))),
  )
  expect(Math.max(...off)).toBeLessThan(12)
}

test('a Person crops, replaces and removes their Profile photo', async ({ page }) => {
  await signInPage(page, 'Grace Hopper')
  const shot = screenshots(page)
  await gotoHydrated(page, '/profile')
  await expect(photoGroup(page)).toContainText('GH')
  await expect(photoGroup(page).getByRole('button', { name: 'Remove' })).toHaveCount(0)
  await shot('initials')
  await page.getByLabel('Headline').fill('Not saved yet')

  await pick(page, 'Upload', 'me.png', await quadrants(page))
  await expect(cropper(page)).toContainText('100%')
  const fixed = await boxOf(frame(page))
  const area = await boxOf(cropper(page).locator('.reactEasyCrop_Container'))
  expect(fixed.width).toBeCloseTo(fixed.height, 0)
  expect(fixed.x + fixed.width / 2).toBeCloseTo(area.x + area.width / 2, 0)
  expect(fixed.y + fixed.height / 2).toBeCloseTo(area.y + area.height / 2, 0)
  await expect(frame(page)).toHaveCSS('border-radius', '50%')
  // At 100% the image's short side just fills the frame.
  expect((await imageBox(page)).height).toBeCloseTo(fixed.height, 0)
  await shot('crop-at-100')

  await zoom(page).fill('2')
  await expect(cropper(page)).toContainText('200%')
  expect((await imageBox(page)).height).toBeCloseTo(fixed.height * 2, 0)
  await frame(page).hover()
  await page.mouse.wheel(0, 200)
  await expect(cropper(page)).not.toContainText('200%')
  await zoom(page).fill('1.5')
  const before = await imageBox(page)
  await frame(page).hover()
  await page.mouse.down()
  await page.mouse.move(fixed.x + fixed.width / 2 + 40, fixed.y + fixed.height / 2 + 30, {
    steps: 4,
  })
  await page.mouse.up()
  await expect
    .poll(async () => {
      const after = await imageBox(page)
      return [Math.round(after.x - before.x), Math.round(after.y - before.y)]
    })
    .toEqual([40, 30])
  expect(await boxOf(frame(page))).toEqual(fixed)
  await shot('dragged-and-zoomed')

  await zoom(page).fill('1')
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(cropper(page)).toHaveCount(0)
  await expect(preview(page)).toBeVisible()
  const header = page.getByRole('banner').getByRole('button', { name: 'Grace Hopper' })
  await expect(header.locator('img')).toBeVisible()
  await expect(page.getByLabel('Headline')).toHaveValue('Not saved yet')
  const saved = await savedPhoto(page)
  expect(saved).toMatchObject({ type: 'image/webp', width: 1024, height: 1024 })
  // The full square, corners outside the circle included.
  expectColors(saved.corners, [red, green, blue, yellow])
  await shot('saved')

  await page.reload()
  await expect(preview(page)).toBeVisible()
  const first = await preview(page).getAttribute('src')

  await pick(page, 'Replace', 'other.png', await quadrants(page, [yellow, blue, green, red]))
  await cropper(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(cropper(page)).toHaveCount(0)
  await expect(preview(page)).toHaveAttribute('src', first ?? '')
  await shot('replacement-cancelled')

  await pick(page, 'Replace', 'other.png', await quadrants(page, [yellow, blue, green, red]))
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(preview(page)).not.toHaveAttribute('src', first ?? '')
  expectColors((await savedPhoto(page)).corners, [yellow, blue, green, red])
  expect((await page.request.get(first ?? '')).ok()).toBe(false)
  await shot('replaced')

  await photoGroup(page).getByRole('button', { name: 'Remove' }).click()
  await expect(preview(page)).toHaveCount(0)
  await expect(photoGroup(page)).toContainText('GH')
  await expect(header.locator('img')).toHaveCount(0)
  await expect(photoGroup(page).getByRole('button', { name: 'Upload' })).toBeVisible()
  await shot('removed')
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true })

  test('the photo picker fits desktop and mobile, and pinching zooms', async ({ page }) => {
    await signInPage(page, 'Ada Lovelace')
    const shot = screenshots(page)
    await gotoHydrated(page, '/profile')

    await pick(page, 'Upload', 'me.png', await quadrants(page))
    await expect(cropper(page)).toContainText('100%')
    await layoutShots(page, shot, 'crop')

    // Two fingers move apart from 80 to 160 pixels, around the frame's middle.
    const { x, y, width, height } = await boxOf(frame(page))
    const touches = (gap: number) =>
      [-gap / 2, gap / 2].map((dx, id) => ({ id, x: x + width / 2 + dx, y: y + height / 2 }))
    const devtools = await page.context().newCDPSession(page)
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      touchPoints: { x: number; y: number }[],
    ) => devtools.send('Input.dispatchTouchEvent', { type, touchPoints })
    await touch('touchStart', touches(80))
    await touch('touchMove', touches(120))
    await touch('touchMove', touches(160))
    await touch('touchEnd', [])
    await expect.poll(async () => Number(await zoom(page).inputValue())).toBeGreaterThan(1.3)
    await shot('pinched')

    await cropper(page).getByRole('button', { name: 'Apply' }).click()
    await expect(preview(page)).toBeVisible()
    await layoutShots(page, shot, 'saved')

    await page.setViewportSize({ width: 844, height: 390 })
    await pick(page, 'Replace', 'me.png', await quadrants(page))
    await expect(frame(page)).toBeVisible()
    await expect(cropper(page).getByRole('button', { name: 'Apply' })).toBeInViewport({ ratio: 1 })
    await fitsViewport(page)
  })
})

test('a file that is not a usable image is refused with the reason', async ({ page }) => {
  await signInPage(page, 'Grace Hopper')
  const shot = screenshots(page)
  await gotoHydrated(page, '/profile')
  const uploads: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/profile/setPhoto')) uploads.push(request.url())
  })

  const refused = [
    ['disguised', gif, 'Choose a JPEG, PNG or WebP image.'],
    ['damaged', images.png.slice(0, 60), 'Choose a JPEG, PNG or WebP image.'],
    ['too-large', new Uint8Array(5 * 1024 * 1024 + 1), 'Choose an image of up to 5 MB.'],
    ['too-many-pixels', pngClaiming(10_000, 5_001), 'Choose an image of up to 50 megapixels.'],
  ] as const
  for (const [name, bytes, reason] of refused) {
    await pick(page, 'Upload', `${name}.png`, Buffer.from(bytes))
    await expect(photoGroup(page).getByRole('alert')).toHaveText(reason)
    await expect(cropper(page)).toHaveCount(0)
    await shot(name)
  }
  expect(uploads).toEqual([])
})

test('a failed upload keeps the crop open to try again', async ({ page }) => {
  await signInPage(page, 'Grace Hopper')
  const shot = screenshots(page)
  await gotoHydrated(page, '/profile')
  await page.route('**/api/rpc/profile/setPhoto', (route) => route.fulfill({ status: 500 }), {
    times: 1,
  })

  await pick(page, 'Upload', 'me.png', await quadrants(page))
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(cropper(page).getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await shot('failed')

  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(cropper(page)).toHaveCount(0)
  await expect(preview(page)).toBeVisible()
})
