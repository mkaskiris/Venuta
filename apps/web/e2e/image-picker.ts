import type { Locator, Page } from '@playwright/test'
import { expect } from './fixtures'

export const red = [200, 40, 60]
export const green = [40, 160, 90]
export const blue = [40, 90, 200]
export const yellow = [240, 200, 60]

/** A PNG of `size` pixels in four quadrants, `colors` left to right and top to bottom, with a white disc in the middle. */
export async function quadrants(
  page: Page,
  colors = [red, green, blue, yellow],
  [width, height] = [1600, 1200],
  type = 'image/png',
) {
  const base64 = await page.evaluate(
    async ([width, height, fills, type]) => {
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
      return canvas.toDataURL(type).split(',')[1] ?? ''
    },
    [width, height, colors, type] as const,
  )
  return Buffer.from(base64, 'base64')
}

/** A 1600 × 400 transparent PNG of a logo in `color`: a disc 300 pixels wide at the left, then the name. */
export async function transparentLogo(page: Page, color: string) {
  const base64 = await page.evaluate((color) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 400
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No 2D canvas')
    context.fillStyle = color
    context.arc(200, 200, 150, 0, Math.PI * 2)
    context.fill()
    context.font = 'bold 280px sans-serif'
    context.textBaseline = 'middle'
    context.fillText('Acme', 440, 210, 1100)
    return canvas.toDataURL('image/png').split(',')[1] ?? ''
  }, color)
  return Buffer.from(base64, 'base64')
}

/** As Safari does with a detailed photo: asked for WebP, the browser answers with a PNG, here over 5 MB. */
export async function withoutWebp(page: Page) {
  await page.addInitScript(() => {
    const { toBlob } = HTMLCanvasElement.prototype
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      if (type !== 'image/webp') return toBlob.call(this, callback, type, quality)
      callback(new Blob([new Uint8Array(6 * 1024 * 1024)], { type: 'image/png' }))
    }
  })
}

/** The picker of the image slot labelled `name`. */
export const pickerOf = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
export const cropper = (page: Page) => page.getByRole('dialog', { name: 'Crop image' })
export const frame = (page: Page) => cropper(page).getByRole('application')

/** The button that is the image's place in `picker`. */
export const placeOf = (picker: Locator, action: 'Add' | 'Replace') =>
  picker.getByRole('button', { name: new RegExp(`^${action} image: `) })
/** The ✕ on the image in `picker`. */
export const removeOf = (picker: Locator) => picker.getByRole('button', { name: /^Remove image: / })

export async function pick(
  picker: Locator,
  action: 'Add' | 'Replace',
  name: string,
  buffer: Buffer,
) {
  const chooser = picker.page().waitForEvent('filechooser')
  await placeOf(picker, action).click()
  await (await chooser).setFiles({ name, mimeType: 'image/png', buffer })
}

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not on screen')
  return box
}

/** The type, size, and colours near the four corners of the uploaded image `preview` shows. */
export async function savedImage(preview: Locator) {
  const page = preview.page()
  const src = await preview.getAttribute('src')
  const response = await page.request.get(src ?? '')
  const bytes = await response.body()
  const type = response.headers()['content-type']
  const { colors: corners, ...size } = await colorsAt(page, bytes, nearCorners)
  return { type, bytes, ...size, corners }
}

const nearCorners = [0.015, 0.985].flatMap((y) => [0.015, 0.985].map((x) => [x, y] as const))

/** The size of the image in `bytes`, and its colours and opacity (0 to 255) at `points`, each a share of its width and height. */
export async function colorsAt(
  page: Page,
  bytes: Buffer,
  points: readonly (readonly [x: number, y: number])[],
) {
  return page.evaluate(
    async ([base64, points]) => {
      const blob = new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))])
      const bitmap = await createImageBitmap(blob)
      const { width, height } = bitmap
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No 2D canvas')
      context.drawImage(bitmap, 0, 0)
      const pixels = points.map(([x, y]) => [
        ...context.getImageData(Math.floor(x * width), Math.floor(y * height), 1, 1).data,
      ])
      return {
        width,
        height,
        colors: pixels.map((pixel) => pixel.slice(0, 3)),
        opacity: pixels.map((pixel) => pixel[3]),
      }
    },
    [bytes.toString('base64'), points] as const,
  )
}

/** WebP is lossy, so colours only come close. */
export function expectColors(actual: number[][], expected: number[][]) {
  const off = actual.flatMap((color, i) =>
    color.map((c, j) => Math.abs(c - (expected[i]?.[j] ?? 0))),
  )
  expect(Math.max(...off)).toBeLessThan(12)
}
