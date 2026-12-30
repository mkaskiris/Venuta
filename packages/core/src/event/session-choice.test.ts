import { expect, it } from 'vitest'
import { choicesFor, doorOrder } from './session-choice.ts'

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
    { days: [1, 3], places: [{ sessionId: 'held', checkedInAt: null }] },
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
