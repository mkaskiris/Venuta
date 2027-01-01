import { describe, expect, it } from 'vitest'
import { changeOf, type EventChange, type EventPlace } from './event-change.ts'

const megaron = { kind: 'in_person', venueName: 'Megaron', address: 'Athens' } as const

const summit: EventPlace = {
  startsAt: new Date('2099-05-20T06:00:00Z'),
  endsAt: new Date('2099-05-20T14:00:00Z'),
  timeZone: 'Europe/Athens',
  location: megaron,
}

const times = { startsAt: summit.startsAt, endsAt: summit.endsAt, timeZone: summit.timeZone }

describe('changeOf', () => {
  it.each<[string, Partial<EventPlace>, EventChange]>([
    ['nothing', {}, { timesBefore: null, locationBefore: null }],
    [
      'the same times as new Dates',
      { startsAt: new Date('2099-05-20T06:00:00Z') },
      { timesBefore: null, locationBefore: null },
    ],
    [
      'the start',
      { startsAt: new Date('2099-05-20T07:00:00Z') },
      { timesBefore: times, locationBefore: null },
    ],
    [
      'the end',
      { endsAt: new Date('2099-05-20T15:00:00Z') },
      { timesBefore: times, locationBefore: null },
    ],
    ['the time zone', { timeZone: 'Europe/London' }, { timesBefore: times, locationBefore: null }],
    [
      'the venue',
      { location: { ...megaron, venueName: 'Onassis' } },
      { timesBefore: null, locationBefore: megaron },
    ],
    [
      'the address',
      { location: { ...megaron, address: 'Piraeus' } },
      { timesBefore: null, locationBefore: megaron },
    ],
    [
      'to online',
      { location: { kind: 'online', url: 'https://meet.example.com' } },
      { timesBefore: null, locationBefore: megaron },
    ],
  ])('after changing %s, gives what each changed part was', (_, change, expected) => {
    expect(changeOf(summit, { ...summit, ...change })).toEqual(expected)
  })

  const online = { kind: 'online', url: 'https://meet.example.com/a' } as const

  it.each([
    ['unchanged', online.url, null],
    ['changed', 'https://meet.example.com/b', online],
  ])('detects whether the join link is %s', (_, url, expected) => {
    const change = changeOf(
      { ...summit, location: online },
      { ...summit, location: { kind: 'online', url } },
    )

    expect(change.locationBefore).toEqual(expected)
  })
})
