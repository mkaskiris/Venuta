import path from 'node:path'
import { type Page, test } from '@playwright/test'
import { settled } from './layout'

/**
 * Saves numbered screenshots of each step into `$SHOTS` when it is set, for the person who
 * reviews the change. A no-op otherwise.
 * Files are named `<test title>-<step>-<name>.jpg`, so the tests of one spec
 * don't overwrite each other's steps. A step in another tab passes that tab.
 *
 * Waits for animations to end first, with or without `$SHOTS`, so a test runs the same either
 * way. A `@motion` test may want a still halfway, so it calls `settled` itself.
 */
export function screenshots(page: Page, { fullPage = false } = {}) {
  const title = test
    .info()
    .title.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const isMotion = test.info().tags.includes('@motion')
  let step = 0
  return async (name: string, tab = page) => {
    if (!isMotion) await settled(tab)
    const dir = process.env.SHOTS
    if (!dir) return
    step++
    const file = `${title}-${String(step).padStart(2, '0')}-${name}.jpg`
    await tab.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 80, fullPage })
    // Lingers on the step, so the video shows it long enough to read.
    if (isMotion) await tab.waitForTimeout(1500)
  }
}
