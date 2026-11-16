import path from 'node:path'
import { type Page, test } from '@playwright/test'

/**
 * Saves numbered screenshots of each step into `$SHOTS` when it is set, for PR
 * evidence (.claude/skills/venuta-mode/scripts/pr-screenshots.mjs). A no-op otherwise.
 * Files are named `<test title>-<step>-<name>.png`, so the tests of one spec
 * don't overwrite each other's steps.
 */
export function screenshots(page: Page) {
  const title = test
    .info()
    .title.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  let step = 0
  return async (name: string) => {
    const dir = process.env.SHOTS
    if (!dir) return
    step++
    const file = `${title}-${String(step).padStart(2, '0')}-${name}.png`
    await page.screenshot({ path: path.join(dir, file) })
  }
}
