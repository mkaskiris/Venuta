import { call } from '@orpc/server'
import { asksForSessions } from '@venuta/core/rules'
import { expect, it, vi } from 'vitest'
import { createTestAuth, testContext } from '#/testing/auth'
import { addSession, orgWithDayTicket, showAgenda } from '#/testing/event'
import { visit, visitHeaders } from '#/testing/visit'
import { event } from './event.router'

vi.mock('@tanstack/react-start/server', () => ({ getRequestHeaders: () => visitHeaders.current }))
// The router imports every route, and the webhook's reads the server's environment, which tests don't set.
vi.mock('#/env', () => ({ env: {} }))

it('the Event page offers each ticket the Sessions it covers, and none while the agenda is hidden', async () => {
  const org = await orgWithDayTicket(['2099-05-21'])
  await addSession(org, 'Pricing', { places: 40 })
  await addSession(org, 'Interviews')
  await addSession(org, 'Critique', { day: 2 })
  const visitor = testContext(createTestAuth())
  const offers = async () => {
    const page = await call(event.getPublished, { code: org.code }, { context: visitor })
    return page.event.ticketTypes.map((type) => [
      type.sessions.map(({ title }) => title),
      asksForSessions([type]),
    ])
  }
  const html = async () => (await visit(`/events/${org.eventSlug}`, visitor)).text()

  expect(await offers()).toEqual([
    [[], false],
    [[], false],
  ])
  expect(await html()).not.toContain('Critique')

  await showAgenda(org)

  expect(await offers()).toEqual([
    [['Interviews', 'Pricing', 'Critique'], true],
    [['Critique'], false],
  ])
  const shown = await html()
  expect(shown).toContain('Critique')
  // How many chose a Session, or its limit, is for the organizer.
  expect(shown).not.toMatch(/chosenCount|places:40/)
})
