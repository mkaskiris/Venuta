import { stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, type Page, test } from '@playwright/test'

/**
 * Saves numbered screenshots of each step into `$SHOTS` when it is set, for PR
 * evidence (.claude/skills/venuta-mode/scripts/pr-evidence.mjs). A no-op otherwise.
 * Files are named `<test title>-<step>-<name>.jpg`, so the tests of one spec
 * don't overwrite each other's steps. A step in another tab passes that tab.
 */
export function screenshots(page: Page) {
  const title = test
    .info()
    .title.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  let step = 0
  return async (name: string, tab = page) => {
    const dir = process.env.SHOTS
    if (!dir) return
    step++
    if (step === 1) await markVideoStart(page, path.join(dir, `${title}.start`))
    const file = `${title}-${String(step).padStart(2, '0')}-${name}.jpg`
    await tab.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 80 })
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

export async function fitsViewport(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  )
}

export async function responsiveShots(
  page: Page,
  shot: ReturnType<typeof screenshots>,
  name: string,
) {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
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
}
