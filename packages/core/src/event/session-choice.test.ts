import { expect, it } from 'vitest'
import { choicesFor } from './session-choice.ts'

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
    { days: [1, 3], heldIds: ['held'] },
    [session('held'), session('other')],
    oneDay,
    now,
  )

  expect(choices).toMatchObject([
    { id: 'held', held: true, started: false, refusal: 'uncovered', placesLeft: null },
  ])
})
