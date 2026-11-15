import path from 'node:path'
import type { Page } from '@playwright/test'

/**
 * Saves numbered screenshots of each step into `$SHOTS` when it is set, for PR
 * evidence (.claude/skills/venuta-mode/scripts/pr-screenshots.mjs). A no-op otherwise.
 */
export function screenshots(page: Page) {
  let step = 0
  return async (name: string) => {
    const dir = process.env.SHOTS
    if (!dir) return
    step++
    await page.screenshot({ path: path.join(dir, `${String(step).padStart(2, '0')}-${name}.png`) })
  }
}
