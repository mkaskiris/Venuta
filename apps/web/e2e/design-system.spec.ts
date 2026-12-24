import { designSystemUrl } from '../playwright.config'
import { expect, test } from './fixtures'
import { focusIsVisible, layoutShots } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test('the design system page shows every shared component', async ({ page }) => {
  const shot = screenshots(page)
  await gotoHydrated(page, designSystemUrl)
  for (const name of [
    'Colors',
    'Type',
    'Button',
    'Fields',
    'Avatar',
    'StatusText',
    'Alert',
    'Card and StubPanel',
    'Table',
    'Dialog and AlertDialog',
  ]) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  }
  await layoutShots(page, shot, 'design-system')
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every shared control shows keyboard focus in ${colorScheme} mode`, async ({ page }) => {
    const shot = screenshots(page)
    await page.emulateMedia({ colorScheme })
    await gotoHydrated(page, designSystemUrl)
    await focusIsVisible(page)
    await page.getByRole('button', { name: 'default' }).first().focus()
    await shot(`focus-${colorScheme}`)
  })
}
