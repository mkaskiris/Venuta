import { expect, it } from 'vitest'
import { newEventValues } from './event-form'

it.each([
  ['the next full hour', '2026-12-26T12:20:00Z', '2026-12-26 15:00', '2026-12-26 17:00'],
  ['an hour on from a full hour', '2026-12-26T12:00:00Z', '2026-12-26 15:00', '2026-12-26 17:00'],
  ['late in the evening', '2026-12-26T20:20:00Z', '2026-12-26 23:00', '2026-12-27 01:00'],
  ['the last hour of the year', '2026-12-31T21:20:00Z', '2027-01-01 00:00', '2027-01-01 02:00'],
  // The clocks go from 03:00 to 04:00.
  ['over a change of the clocks', '2027-03-28T00:20:00Z', '2027-03-28 04:00', '2027-03-28 06:00'],
])('starts a new Event for two hours at %s', (_, now, start, end) => {
  const values = newEventValues('Europe/Athens', new Date(now))
  expect(`${values.startDate} ${values.startTime}`).toBe(start)
  expect(`${values.endDate} ${values.endTime}`).toBe(end)
})
