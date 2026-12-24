import { describe, expect, it } from 'vitest'
import { byHeadedDay } from './agenda-days'

const oneDay = {
  startsAt: new Date('2027-05-07T06:00:00Z'),
  endsAt: new Date('2027-05-07T14:00:00Z'),
  timeZone: 'Europe/Athens',
}
const twoDays = { ...oneDay, endsAt: new Date('2027-05-08T14:00:00Z') }

describe('byHeadedDay', () => {
  it.each([
    [
      'a day of the Event has its number and date',
      twoDays,
      [1, 2],
      ['Day 1 · Friday 7 May', 'Day 2 · Saturday 8 May'],
    ],
    [
      'a day outside its dates has only its date',
      twoDays,
      [0, 1, 3],
      ['Thursday 6 May', 'Day 1 · Friday 7 May', 'Sunday 9 May'],
    ],
    ['one day with every Session on it has none', oneDay, [1, 1], [null]],
    [
      'one day with a Session outside it has them all',
      oneDay,
      [0, 1],
      ['Thursday 6 May', 'Day 1 · Friday 7 May'],
    ],
    ['one day with its only Session outside it has it', oneDay, [2], ['Saturday 8 May']],
    ['several days with every Session on the first has it', twoDays, [1], ['Day 1 · Friday 7 May']],
  ])('%s', (_, event, days, headings) => {
    const sessions = days.map((day) => ({ day }))

    const grouped = byHeadedDay(event, sessions)

    expect(grouped.map(({ heading }) => heading)).toEqual(headings)
    expect(grouped.flatMap((group) => group.sessions)).toEqual(sessions)
  })
})
