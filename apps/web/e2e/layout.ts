import type { Page } from '@playwright/test'
import { expect } from './fixtures'
import type { screenshots } from './shots'

/** Nothing on the page scrolls sideways. */
export async function fitsViewport(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  )
}

/**
 * Checks the page fits at desktop and phone widths, and shoots it in light and
 * dark at each, as `<name>-<width>-<scheme>`. The viewport grows to the page's
 * height, so each still shows the whole screen. Leaves a 390 by 844 phone viewport.
 */
export async function layoutShots(page: Page, shot: ReturnType<typeof screenshots>, name: string) {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width, height: Math.max(844, height) })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await fitsViewport(page)
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation instanceof CSSTransition)
            .map((animation) => animation.finished),
        ),
      )
      await shot(`${name}-${width}-${colorScheme}`)
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
}
