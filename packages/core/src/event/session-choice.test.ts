import { describe, expect, it } from 'vitest'
import {
  changesTo,
  choicesFor,
  doorOrder,
  hasChange,
  type SessionChoice,
  sessionNumber,
} from './session-choice.ts'

it('a place on a day the Event lost stays listed, and can still be given up', () => {
  const oneDay = {
    startsAt: new Date('2027-03-12T07:00:00Z'),
    endsAt: new Date('2027-03-12T16:00:00Z'),
    timeZone: 'Europe/Athens',
  }
  const session = (id: string) => ({
    id,
    title: id,
    room: null,
    day: 3,
    startsAt: '09:00',
    endsAt: '10:00',
    entry: 'chosen' as const,
    places: null,
    chosenCount: 1,
  })
  const now = new Date('2027-03-01T00:00:00Z')

  const choices = choicesFor(
    { admits: { kind: 'days', days: [1, 3] }, places: [{ sessionId: 'held', checkedInAt: null }] },
    [session('held'), session('other')],
    oneDay,
    now,
  )

  expect(choices).toMatchObject([
    { id: 'held', held: true, started: false, refusal: 'uncovered', placesLeft: null },
  ])
})

it('the door lists the Session on now or next first, one past midnight too, and ended ones last', () => {
  const nights = { startsAt: new Date('2027-03-12T18:00:00Z'), timeZone: 'Europe/Athens' }
  const at = (id: string, day: number, startsAt: string, endsAt: string) => ({
    id,
    title: id,
    day,
    startsAt,
    endsAt,
  })
  const sessions = [
    at('tomorrow', 2, '20:00', '21:00'),
    at('ended', 1, '21:00', '22:00'),
    at('ends as it is', 1, '22:00', '00:30'),
    at('on now', 1, '23:00', '01:00'),
  ]
  // 00:30 in Athens, on Day 2.
  const now = new Date('2027-03-12T22:30:00Z')

  expect(doorOrder(sessions, nights, now).map(({ id }) => id)).toEqual([
    'on now',
    'tomorrow',
    'ended',
    'ends as it is',
  ])
})

describe('a ticket for 2 Sessions', () => {
  const two = { kind: 'sessions', count: 2 } as const
  const choice = (id: string, change: Partial<SessionChoice> = {}): SessionChoice => ({
    id,
    title: id,
    room: null,
    day: 1,
    startsAt: '10:00',
    endsAt: '11:00',
    held: false,
    checkedIn: false,
    started: false,
    refusal: null,
    placesLeft: null,
    ...change,
  })
  const held = { held: true }

  it.each([
    ['new, with both', ['c', 'd'], undefined, true],
    ['new, with one', ['c'], undefined, false],
    ['new, with one twice', ['c', 'c'], undefined, false],
    ['new, with three', ['c', 'd', 'e'], undefined, false],
    ['with both, swapping one', ['a', 'c'], 2, true],
    ['with both, giving one up', ['a'], 2, false],
    ['with one left, swapping it', ['c'], 1, true],
    ['with one left, picking the other', ['a', 'c'], 1, true],
    ['with one left, giving it up', [], 1, false],
    ['with one left, picking two more', ['a', 'c', 'd'], 1, false],
  ])('%s', (_, ids, places, isSaved) => {
    const choices = ['a', 'b', 'c', 'd', 'e'].map((id, index) =>
      choice(id, index < (places ?? 0) ? held : {}),
    )

    expect(changesTo(choices, ids, sessionNumber(two, places))).toMatchObject(
      isSaved ? { ok: true } : { ok: false, reason: 'SESSION_COUNT_WRONG', count: 2 },
    )
  })

  const over = { started: true, refusal: 'started' } as const
  it.each([
    ['none once both have started', [{ ...held, ...over }, { ...held, ...over }, {}], false],
    ['a swap for the one that has not', [{ ...held, ...over }, held, {}], true],
    ['none when nothing is left to swap for', [held, held, over], false],
    ['another when one was deleted', [{ ...held, ...over }, {}], true],
  ])('has %s to change', (_, choices, has) => {
    expect(
      hasChange(
        two,
        choices.map((change, index) => choice(`${index}`, change)),
      ),
    ).toBe(has)
  })
})
