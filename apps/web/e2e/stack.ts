import type { Page } from '@playwright/test'
import { panel } from './buying'
import { expect } from './fixtures'
import { boxOf } from './image-picker'

/** The stack of tickets on an Event's page or in My tickets. */
export const stack = (page: Page) => page.locator('main [data-slot=ticket-stack]').first()

/** The ticket called `name` in the stack. */
export const inStack = (page: Page, name: string) =>
  stack(page).getByRole('radio', { name: new RegExp(`^${name}, `) })

/** The Ticket Type called `name` in the list. */
export const inList = (page: Page, name: string) =>
  panel(page).getByRole('radio', { name, exact: true })

export const slotOf = (page: Page, name: string) =>
  stack(page)
    .locator('.ticket-slot')
    .filter({ has: page.getByRole('radio', { name: new RegExp(`^${name}, `) }) })

/** The ticket called `name` is in front, and the stack and the list both say it is chosen. */
export async function expectChosen(page: Page, name: string) {
  await expect(inStack(page, name)).toBeChecked()
  await expect(stack(page).getByRole('radio', { checked: true })).toHaveCount(1)
  await expect(slotOf(page, name)).toHaveAttribute('data-position', '0')
  if (await panel(page).isVisible()) await expect(inList(page, name)).toBeChecked()
}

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
