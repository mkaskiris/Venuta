import type { Locator } from '@playwright/test'
import jsQR from 'jsqr'
import { expect } from './fixtures'

export async function scan(image: Locator) {
  await expect(image).toBeVisible()
  const { pixels, width, height } = await image.evaluate(async (element) => {
    const img = new Image()
    if (element instanceof HTMLImageElement) {
      img.src = element.src
    } else {
      const svg = new XMLSerializer().serializeToString(element)
      img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
    }
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 300
    canvas.height = 300
    const { width, height } = canvas
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas context')
    context.drawImage(img, 0, 0, width, height)
    return {
      pixels: Array.from(context.getImageData(0, 0, width, height).data, (byte) =>
        String.fromCharCode(byte),
      ).join(''),
      width,
      height,
    }
  })
  const code = jsQR(
    Uint8ClampedArray.from(pixels, (byte) => byte.charCodeAt(0)),
    width,
    height,
  )
  if (!code) throw new Error('Unreadable ticket code')
  return code.data
}
