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
  const dialog = page.getByRole('dialog')
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  return dialog
}

async function showCode(page: Page, text: string) {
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

test('staff scan an unassigned ticket, undo, rescan and see the first time on a deliberate repeat', async ({
  page,
  request,
}) => {
  const { url, buyer, unnamed } = await ticketsAtDoor(page, request)
  await showCode(page, unnamed)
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

for (const problem of ['denied', 'unsupported'] as const) {
  test(`staff can use manual search when camera access is ${problem}`, async ({
    page,
    request,
  }) => {
    const { url } = await ticketsAtDoor(page, request)
    await page.addInitScript((problem) => {
      if (problem === 'unsupported') {
        Object.defineProperty(navigator, 'mediaDevices', { value: undefined })
      } else {
        navigator.mediaDevices.getUserMedia = async () => {
          throw new DOMException('', 'NotAllowedError')
        }
      }
    }, problem)
    const shot = screenshots(page)
    const dialog = await openScanner(page, url)
    await expect(dialog.getByRole('alert')).toContainText(
      problem === 'denied' ? 'Camera access denied' : 'No camera available',
    )
    await shot('camera-unavailable')
    await dialog.getByRole('button', { name: 'Search manually' }).click()
    const field = page.getByLabel('Find an attendee or buyer')
    await expect(field).toBeFocused()
    await field.fill('Ada')
    await expect(page.getByRole('button', { name: 'Check in Ada Buyer' })).toBeVisible()
    await shot('search')
  })
}

test('staff see an offline failure and have to rescan the named ticket after reconnecting', async ({
  page,
  request,
  context,
}) => {
  const { url, named } = await ticketsAtDoor(page, request)
  await page.addInitScript((token) => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      const stream = canvas.captureStream()
      canvas.getContext('2d')?.fillRect(0, 0, canvas.width, canvas.height)
      return stream
    }
    let presented = false
    window.addEventListener('offline', () => {
      presented = true
    })
    Object.assign(window, {
      BarcodeDetector: class {
        static async getSupportedFormats() {
          return ['qr_code']
        }
        async detect() {
          return presented ? [{ rawValue: token, cornerPoints: [] }] : []
        }
      },
    })
  }, named)
  const shot = screenshots(page)
  const dialog = await openScanner(page, url)
  await expect(dialog).toContainText('Point the camera')
  await shot('ready')
  await context.setOffline(true)
  await expect(dialog.getByRole('alert')).toContainText('Check-in couldn’t be confirmed')
  await expect(dialog.getByText('Checked in', { exact: true })).toHaveCount(0)
  await expect(dialog).toContainText('0 of 2 checked in')
  await shot('offline')

  let sent = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/event/checkInByCode')) sent++
  })
  await context.setOffline(false)
  await dialog.getByRole('button', { name: 'Scan next' }).click()
  await expect(dialog.getByText('Checked in', { exact: true })).toBeVisible()
  await expect(dialog).toContainText('1 of 2 checked in')
  await expect(dialog.getByRole('alert')).toContainText('Ada Buyer')
  await expect(dialog.getByRole('alert')).toContainText('General admission')
  await expect(dialog.getByRole('alert')).not.toContainText('Unassigned')
  expect(sent).toBe(1)
  await shot('confirmed')
})

test('staff get a refusal without opening, displaying or logging a scanned URL', async ({
  page,
  request,
}) => {
  const { url } = await ticketsAtDoor(page, request)
  const payload = 'https://example.invalid/this-is-no-ticket'
  await showCode(page, payload)
  const shot = screenshots(page)
  const logged: string[] = []
  page.on('console', (message) => logged.push(message.text()))
  const dialog = await openScanner(page, url)
  await expect(dialog.getByRole('alert')).toContainText("This isn't a current ticket")
  await expect(dialog).not.toContainText(payload)
  await expect(dialog).toContainText('0 of 2 checked in')
  await expect(page).toHaveURL(url)
  expect(logged.join(' ')).not.toContain(payload)
  await shot('refused')
})
