import { expect, it, vi } from 'vitest'
import { createTestAuth, testContext } from '#/testing/auth'
import { orgWithDayTicket, setSales } from '#/testing/event'
import { visit, visitHeaders } from '#/testing/visit'

vi.mock('@tanstack/react-start/server', () => ({ getRequestHeaders: () => visitHeaders.current }))
// The router imports every route, and the webhook's reads the server's environment, which tests don't set.
vi.mock('#/env', () => ({ env: {} }))

it.each([
  ['its own date for one day', ['2099-05-21'], '|21|May|', 'Thu · 2099'],
  [
    'its first and last date for several',
    ['2099-05-21', '2099-05-22'],
    '|21–22|May|',
    'Thu–Fri · 2099',
  ],
])('a ticket on the Event page shows %s', async (_, dates, large, small) => {
  const org = await orgWithDayTicket(dates)
  await setSales(org.owner, org.ticketTypeId, { salesEndAt: new Date('2026-01-01T00:00Z') })

  const response = await visit(`/events/${org.eventSlug}`, testContext(createTestAuth()))
  const text = (await response.text())
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, '|')
    .replace(/\|+/g, '|')

  expect(text).toContain(large)
  expect(text).toContain(small)
})
