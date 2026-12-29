import type { Locator, Page } from '@playwright/test'
import jsQR from 'jsqr'
import QRCode from 'qrcode'
import { expect } from './fixtures'
import { gotoHydrated } from './session'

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

export async function openScanner(page: Page, url: string) {
  await gotoHydrated(page, url)
  await page.getByRole('button', { name: 'Scan tickets' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  return dialog
}

export async function showCode(page: Page, text: string) {
  // A real QR image stays in view across many frames, with no native detector.
  await page.addInitScript(
    (src) => {
      Reflect.deleteProperty(window, 'BarcodeDetector')
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 400
        const image = new Image()
        image.src = src
        await image.decode()
        const stream = canvas.captureStream(15)
        canvas.getContext('2d')?.drawImage(image, 0, 0)
        return stream
      }
    },
    await QRCode.toDataURL(text, { width: 400 }),
  )
}
