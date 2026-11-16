import path from 'node:path'
import { type Page, test } from '@playwright/test'

/**
 * Saves numbered screenshots of each step into `$SHOTS` when it is set, for PR
 * evidence (.claude/skills/venuta-mode/scripts/pr-screenshots.mjs). A no-op otherwise.
 * Files are named `<test title>-<step>-<name>.jpg`, so the tests of one spec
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
    const file = `${title}-${String(step).padStart(2, '0')}-${name}.jpg`
    // JPEG: about 5x smaller than PNG, and the files are kept in git (pr-assets).
    await page.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 80 })
  }
}
