import { describe, expect, it, vi } from 'vitest'
import { createTestAuth, testContext } from '#/testing/auth'
import { orgWithPublishedEvent, setSales } from '#/testing/event'
import { visit, visitHeaders } from '#/testing/visit'

vi.mock('@tanstack/react-start/server', () => ({ getRequestHeaders: () => visitHeaders.current }))
// The router imports every route, and the webhook's reads the server's environment, which tests don't set.
vi.mock('#/env', () => ({ env: {} }))

/** The page as a signed-out visitor gets it, and its text with a | for each tag. */
async function pageOf(slug: string) {
  const response = await visit(`/events/${slug}`, testContext(createTestAuth()))
  const html = (await response.text()).replace(/<script[\s\S]*?<\/script>/g, '')
  return { html, text: html.replace(/<[^>]+>/g, '|') }
}

const buying = /Get ticket|Choose your tickets|One more |Continue ·/

describe('the public page of an Event with one Ticket Type', () => {
  it.each([
    [
      'before its sales start',
      { salesStartAt: new Date('2100-03-05T08:00:00Z') },
      { panel: 'On sale Friday 5 March, 10:00', bar: 'Not on sale yet' },
    ],
    [
      'after its sales end',
      { salesEndAt: new Date('2026-01-01T00:00:00Z') },
      { panel: 'Sales ended', bar: 'Sales ended' },
    ],
  ])('%s says so in the list, on the button and in the bar, and offers nothing to buy', async (_, period, says) => {
    const org = await orgWithPublishedEvent({
      startsAt: '2100-05-20T09:00',
      endsAt: '2100-05-20T17:00',
    })
    await setSales(org.owner, org.ticketTypeId, period)

    const { html, text } = await pageOf(org.eventSlug)

    const [, bar = ''] = html.split('data-slot="ticket-bar"')
    expect(bar).toContain(says.bar)
    expect(bar).toContain(says.panel)
    expect(bar).toContain('See tickets')
    // The list, the button below it and the bar.
    expect(text.split(`|${says.panel}|`).length - 1).toBeGreaterThanOrEqual(3)
    expect(html).not.toMatch(buying)
  })

  it('offers it to buy while it is on sale', async () => {
    const org = await orgWithPublishedEvent()

    const { html, text } = await pageOf(org.eventSlug)

    expect(text).toMatch(/Get ticket/)
    expect(html).toContain('One more General admission')
    expect(text).not.toContain('Sales ended')
  })
})
