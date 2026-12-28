import type { Locator, Page } from '@playwright/test'
import { expect } from './fixtures'
import type { screenshots } from './shots'

/** Nothing on the page, or in an open dialog, scrolls sideways. */
export async function fitsViewport(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  )
  // A dialog scrolls on its own, so what overflows it never widens the page.
  for (const dialog of await page.locator('dialog[open], [role=dialog]').all()) {
    const { scrollWidth, clientWidth } = await dialog.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }))
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
  }
}

/**
 * Presses `save` on a laptop, then on a phone, where the dialog says each time why it was refused:
 * all of that and its Reload in view, with nothing scrolled but the dialog. Leaves a laptop viewport.
 */
export async function refusalIsInView(
  page: Page,
  save: Locator,
  shot: ReturnType<typeof screenshots>,
  name: string,
) {
  const laptop = { width: 1280, height: 720 }
  const refusal = page.getByRole('dialog').getByRole('alert')
  for (const [still, viewport] of [
    [name, laptop],
    [`${name}-phone`, { width: 390, height: 844 }],
  ] as const) {
    await page.setViewportSize(viewport)
    const scrolled = await page.evaluate(() => window.scrollY)
    const refused = page.waitForResponse('**/api/rpc/event/update*')
    await save.click()
    // The message of the press before goes once this one is sent, so what shows next is new.
    await refused
    await expect(refusal.getByRole('button', { name: 'Reload' })).toBeInViewport({ ratio: 1 })
    await expect(refusal).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled)
    await shot(still)
  }
  await page.setViewportSize(laptop)
}

/** The text of `element` isn't broken over two lines. */
export async function isOnOneLine(element: Locator) {
  const tops = await element.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return [...new Set(Array.from(range.getClientRects(), ({ top }) => Math.round(top)))]
  })
  expect(tops).toHaveLength(1)
}

/**
 * Waits for running animations and transitions to end, or to be cut short by a newer one.
 * An endless one, such as a spinner, is left running.
 */
export async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .filter((a) => a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY)
        .map((a) => a.finished),
    ),
  )
}

/** Tabs through every control inside `scope`, expecting to reach each one and see a focus ring on it. */
export async function focusIsVisible(page: Page, scope = 'body > header, body > main') {
  const controls = await page.evaluateHandle(
    (scope) =>
      [...document.querySelectorAll('a[href], button, input, select, textarea')]
        .filter((control) => control.closest(scope))
        .filter((control) => control.checkVisibility() && !control.matches(':disabled'))
        // Tab stops only at the chosen radio button of a group, and never at a negative tabindex.
        .filter((control) => !control.matches('[type=radio]:not(:checked), [tabindex="-1"]')),
    scope,
  )
  const names = await controls.evaluate((list) =>
    list.map((control, i) => `${i} ${control.outerHTML.slice(0, 80)}`),
  )
  const rings = new Map<number, string>()
  // Twice as many Tabs as controls, so the walk can start anywhere and wrap past the browser's own stops.
  for (let press = 0; press < names.length * 2 && rings.size < names.length; press++) {
    await page.keyboard.press('Tab')
    const { index, ring } = await controls.evaluate((list) => {
      const focused = document.activeElement ?? document.body
      const { outlineStyle, outlineWidth } = getComputedStyle(focused)
      return { index: list.indexOf(focused), ring: `${outlineStyle} ${outlineWidth}` }
    })
    if (index >= 0) rings.set(index, ring)
  }
  expect(names).not.toEqual([])
  expect(names.map((name, i) => `${name}: ${rings.get(i)}`)).toEqual(
    names.map((name) => `${name}: solid 2px`),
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
      await settled(page)
      await shot(`${name}-${width}-${colorScheme}`)
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
}

/** The page, or `scope` on it, has one main button, named `name`, or none; its other actions are outlined or links. */
export async function mainButtonIs(
  page: Page,
  name: string | null,
  scope = page.locator('body > main'),
) {
  const main = scope.locator('[data-slot=button][data-variant=default]')
  await expect(main).toHaveText(name === null ? [] : [name])
}
