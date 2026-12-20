import type { Page } from '@playwright/test'
import QRCode from 'qrcode'
import { ticketsAtDoor } from './arrange'
import { expect, test } from './fixtures'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test.use({ viewport: { width: 390, height: 844 } })

async function openScanner(page: Page, url: string) {
  await gotoHydrated(page, url)
  await page.getByRole('button', { name: 'Scan tickets' }).click()
  return page.getByRole('dialog')
}

test('staff scan an unassigned ticket, undo, rescan and see the first time on a deliberate repeat', async ({
  page,
  request,
}) => {
  const { url, buyer, unnamed } = await ticketsAtDoor(page, request)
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
    await QRCode.toDataURL(unnamed, { width: 400 }),
  )
  const shot = screenshots(page)
  let attempts = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/event/checkInByCode')) attempts++
  })
  const dialog = await openScanner(page, url)
  const next = dialog.getByRole('button', { name: 'Scan next' })
  const undo = dialog.getByRole('button', { name: "Undo Unassigned's check-in" })
  await expect(dialog.getByText('Checked in', { exact: true })).toBeVisible()
  await expect(dialog).toContainText('Unassigned')
  await expect(dialog).toContainText(`Bought by Ada Buyer (${buyer.email})`)
  await expect(dialog).toContainText('General admission')
  await expect(dialog).toContainText('1 of 2 checked in')
  const track = await dialog.locator('video').evaluateHandle((video) => {
    if (!(video instanceof HTMLVideoElement && video.srcObject instanceof MediaStream))
      throw new Error('Missing camera stream')
    return video.srcObject.getVideoTracks()[0]
  })
  await shot('checked-in')
  await undo.click()
  await expect(dialog).toContainText('Check-in undone')
  await expect(dialog).toContainText('0 of 2 checked in')
  expect(attempts).toBe(1)
  await shot('undone')

  await next.click()
  await expect(undo).toBeVisible()
  await expect(dialog).toContainText('1 of 2 checked in')
  await shot('rescanned')
  await next.click()
  await expect(dialog).toContainText(/Already checked in .*GMT\+9/)
  await expect(undo).toBeHidden()
  expect(attempts).toBe(3)
  await shot('duplicate')

  await dialog.getByRole('button', { name: 'Search manually' }).click()
  await expect(page.getByLabel('Find an attendee or buyer')).toBeFocused()
  expect(await track.evaluate((t) => t?.readyState)).toBe('ended')
  await expect(page.getByRole('status')).toHaveText('1 of 2 checked in')
  await shot('manual-search')
})
