import type { Page } from '@playwright/test'
import { boxOf } from './image-picker'

/** The stack of tickets on an Event's page or in My tickets. */
export const stack = (page: Page) => page.locator('main [data-slot=ticket-stack]').first()

/** The QR code on the ticket in front, once it is turned over. */
export const qrCode = (page: Page) => stack(page).getByRole('img', { name: /^QR code for ticket/ })

/** Drags sideways across the stack with a finger. */
export async function swipe(page: Page, to: 'left' | 'right') {
  const box = await boxOf(stack(page))
  const y = box.y + box.height / 2
  const middle = box.x + box.width / 2
  const way = to === 'left' ? -1 : 1
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] })
  await touch('touchStart', middle)
  for (const step of [20, 50, 80]) await touch('touchMove', middle + way * step)
  await touch('touchEnd')
  await cdp.detach()
}

/** Drags sideways across the stack with the mouse. */
export async function drag(page: Page, to: 'left' | 'right') {
  const box = await boxOf(stack(page))
  const x = box.x + box.width / 2
  const y = box.y + 200
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + (to === 'left' ? -60 : 60), y, { steps: 4 })
  await page.mouse.up()
}
