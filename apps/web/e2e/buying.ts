import type { Locator, Page } from '@playwright/test'
import { expect } from './fixtures'

/** The card on an Event's page, or the sheet on a phone, where tickets are bought. */
export const panel = (page: Page) => page.getByRole('region', { name: 'Tickets' })

/** How many of the Ticket Type called `name` are chosen, with its minus and plus. */
export const quantityOf = (scope: Page | Locator, name: string) =>
  scope.getByRole('group', { name: `Quantity for ${name}`, exact: true })

export const oneMore = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name: `One more ${name}`, exact: true })

export const oneLess = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name: `One less ${name}`, exact: true })

/** Presses plus or minus until `quantity` tickets of the Ticket Type called `name` are chosen. */
export async function chooseTickets(scope: Page | Locator, name: string, quantity: number) {
  const group = quantityOf(scope, name)
  let now = Number(await group.textContent())
  while (now !== quantity) {
    const more = now < quantity
    await (more ? oneMore : oneLess)(scope, name).click()
    now += more ? 1 : -1
    await expect(group).toHaveText(String(now))
  }
}
