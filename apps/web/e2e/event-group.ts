import type { Page } from '@playwright/test'

/** The groups in the card of an Event's details, in its form or read-only, or the one titled `title`. */
export function eventGroup(page: Page, title: string | RegExp = /^(About|When|Where|Tickets)$/) {
  return page
    .getByRole('main')
    .locator('[data-slot=event-group]')
    .filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) })
}
