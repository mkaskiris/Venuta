import type { Admission } from '@venuta/core/rules'
import { describe, expect, it } from 'vitest'
import { countdown } from './ticket-date'

// Friday 12 to Sunday 14 March 2027, from 09:00 in Athens, two hours ahead of UTC.
const craftDays = {
  startsAt: new Date('2027-03-12T07:00:00Z'),
  endsAt: new Date('2027-03-14T16:00:00Z'),
  timeZone: 'Europe/Athens',
}
const [friday, saturday, sunday] = [1, 2, 3] as const
const thursdayNoon = '2027-03-11T10:00Z'
const fridayAt8 = '2027-03-12T06:00Z'
const fridayAt9 = '2027-03-12T07:00Z'
const saturdayAt5 = '2027-03-13T03:00Z'
const saturdayAt6 = '2027-03-13T04:00Z'
const sundayAt5 = '2027-03-14T03:00Z'
const sundayAt6 = '2027-03-14T04:00Z'

describe('countdown', () => {
  const ofDays = (days: number[]) => ({ admits: { kind: 'days', days } as Admission, sessions: [] })
  const ofSessions = (days: number[]) => ({
    admits: { kind: 'sessions', count: 2 } as Admission,
    sessions: days.map((day) => ({ day })),
  })

  it.each([
    ['before the Event', [sunday], thursdayNoon, 'In 3 days'],
    ['once the Event is on', [saturday], fridayAt9, 'Tomorrow'],
    ['on its day, which has no start time', [saturday], saturdayAt6, 'Today'],
    ['past midnight, until 06:00', [saturday], sundayAt5, 'Today'],
    ['from 06:00 the next morning', [saturday], sundayAt6, null],
    ['before the Event’s start on its first day', [friday, sunday], fridayAt8, 'Today'],
    ['from the Event’s start', [friday, sunday], fridayAt9, 'Happening now'],
    ['past midnight after the first day', [friday, sunday], saturdayAt5, 'Happening now'],
    ['between its days', [friday, sunday], saturdayAt6, 'Tomorrow'],
  ])('of a ticket for some days or for Sessions on them, %s', (_, days, now, text) => {
    expect(countdown(ofDays(days), craftDays, new Date(now))).toBe(text)
    expect(countdown(ofSessions(days), craftDays, new Date(now))).toBe(text)
  })

  it.each([
    [thursdayNoon, 'Tomorrow'],
    [fridayAt8, 'Today'],
    [sundayAt6, 'Happening now'],
  ])('follows the Event without dates of its own, at %s', (now, text) => {
    const whole = { admits: { kind: 'event' } as Admission, sessions: [{ day: sunday }] }

    expect(countdown(whole, craftDays, new Date(now))).toBe(text)
    expect(countdown(ofSessions([]), craftDays, new Date(now))).toBe(text)
  })
})
