import { stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { type Page, test } from '@playwright/test'
import { settled } from './layout'

/**
 * Saves numbered screenshots of each step into `$SHOTS` when it is set, for PR
 * evidence (.claude/skills/venuta-mode/scripts/pr-evidence.mjs). A no-op otherwise.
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
    if (step === 1) await markVideoStart(page, path.join(dir, `${title}.start`))
    const file = `${title}-${String(step).padStart(2, '0')}-${name}.jpg`
    await tab.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 80, fullPage })
    // Lingers on the step, so the recording shows it long enough to read.
    await tab.waitForTimeout(1500)
  }
}

/** Seconds into the recording at the first step; the evidence GIF starts there. */
async function markVideoStart(page: Page, file: string) {
  const video = page.video()
  if (!video) return
  // The video file is created when recording starts.
  const { birthtimeMs } = await stat(await video.path()).catch(() => ({ birthtimeMs: 0 }))
  if (birthtimeMs) await writeFile(file, String((Date.now() - birthtimeMs) / 1000))
}
