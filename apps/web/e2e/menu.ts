import type { Locator, Page } from '@playwright/test'

/** The "⋯" button of what is called `name`, on `scope`. */
export const menuOf = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name: `More actions for ${name}`, exact: true })

/** Picks `item` from the "⋯" menu of what is called `name`. */
export async function choose(page: Page, name: string, item: string) {
  await menuOf(page, name).click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}
