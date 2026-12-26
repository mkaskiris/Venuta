import type { Page } from '@playwright/test'
import { expect } from './fixtures'

/** Types an Event's times, as `YYYY-MM-DDTHH:mm`. A new start date also moves the end. */
export async function fillEventTimes(
  page: Page,
  { starts, ends }: { starts?: string; ends?: string },
) {
  for (const [wallClock, dateLabel, timeLabel] of [
    [starts, 'Starts', 'Start time'],
    [ends, 'Ends', 'End time'],
  ] as const) {
    if (!wallClock) continue
    const at = wallClock.indexOf('T')
    await page.getByLabel(dateLabel).fill(wallClock.slice(0, at))
    // By role, because the open list carries the same label.
    const time = page.getByRole('combobox', { name: timeLabel })
    await time.fill(wallClock.slice(at + 1))
    await closePicker(page)
  }
}

/** Closes an open calendar or list, which may cover what the test presses next, and leaves its field. */
export async function closePicker(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-slot=popover-content]')).toHaveCount(0)
  await page.locator(':focus').blur()
}
