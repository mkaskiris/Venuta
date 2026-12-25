import type { Page } from '@playwright/test'

/** The cards of an Event's details, in its form or read-only, or the one titled `title`. */
export function eventCard(page: Page, title: string | RegExp = /^(About|When|Where|Tickets)$/) {
  return page
    .getByRole('main')
    .locator('[data-slot=card]')
    .filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) })
}
