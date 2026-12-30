import { expect, it } from 'vitest'
import { sessionInput } from './session-input.ts'

const lunch = { title: 'Lunch', day: 1, startsAt: '12:30', endsAt: '13:30' }

it('takes a Session with only a title, day and times', () => {
  expect(sessionInput.parse({ ...lunch, title: ' Lunch ' })).toEqual({
    ...lunch,
    description: '',
    room: '',
    entry: 'chosen',
    places: null,
    performerIds: [],
  })
})

it.each([
  ['each field at its limit', { title: 'a'.repeat(200), room: 'a'.repeat(120), day: 1000 }],
  ['a description at its limit', { description: 'a'.repeat(3000) }],
  ['Day 0', { day: 0 }],
  ['an end on the next day', { startsAt: '22:00', endsAt: '01:00' }],
])('takes %s', (_, change) => {
  expect(sessionInput.parse({ ...lunch, ...change })).toMatchObject(change)
})

it('keeps the Performers in the order they were picked, each once', () => {
  const { performerIds } = sessionInput.parse({ ...lunch, performerIds: ['b', 'a', 'b'] })
  expect(performerIds).toEqual(['b', 'a'])
})

it.each([
  ['a blank title', { title: '  ' }, 'title'],
  ['a title over 200 characters', { title: 'a'.repeat(201) }, 'title'],
  ['a description over 3000 characters', { description: 'a'.repeat(3001) }, 'description'],
  ['a room over 120 characters', { room: 'a'.repeat(121) }, 'room'],
  ['a day before Day 0', { day: -1 }, 'day'],
  ['a day after Day 1000', { day: 1001 }, 'day'],
  ['half a day', { day: 1.5 }, 'day'],
  ['a missing start', { startsAt: '' }, 'startsAt'],
  ['a time off the clock', { endsAt: '24:00' }, 'endsAt'],
  ['an end equal to the start', { endsAt: '12:30' }, 'endsAt'],
])('rejects %s', (_, change, path) => {
  const result = sessionInput.safeParse({ ...lunch, ...change })
  expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path])
})
