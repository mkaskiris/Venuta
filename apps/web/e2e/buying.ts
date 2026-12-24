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

/**
 * Clicks `control` and says how each ticket's place on the page then moves, by Ticket Type:
 * the `animations` and `transitions` that start, and which properties `canTransition`. All read in
 * the page in one frame, so nothing can end first. WebKit restarts a transition of a property when
 * an animation of it ends, so an animated property must not be one that can transition.
 */
export const motionOnClick = (control: Locator) =>
  control.evaluate(async (element: HTMLElement) => {
    element.click()
    await new Promise(requestAnimationFrame)
    const slots =
      document.querySelector('main [data-slot=ticket-stack]')?.querySelectorAll('.ticket-slot') ??
      []
    return Object.fromEntries(
      Array.from(slots, (slot) => {
        const moves = slot.getAnimations()
        return [
          slot.querySelector('input')?.ariaLabel?.split(',')[0],
          {
            animations: moves.flatMap((move) =>
              move instanceof CSSAnimation ? [move.animationName] : [],
            ),
            transitions: moves.flatMap((move) =>
              move instanceof CSSTransition ? [move.transitionProperty] : [],
            ),
            canTransition: getComputedStyle(slot).transitionProperty,
          },
        ]
      }),
    )
  })
