import { describe, expect, it } from 'vitest'
import { eventInput } from './event-input.ts'

const valid = {
  title: 'Tech Summit',
  category: 'Conference',
  description: 'Talks and workshops.',
  startsAt: new Date('2099-03-29T08:00:00Z'),
  endsAt: new Date('2099-03-29T17:00:00Z'),
  timeZone: 'Europe/Athens',
  location: { kind: 'in_person', venueName: 'Megaron', address: 'Vasilissis Sofias, Athens' },
  currency: 'GBP',
} as const

describe('eventInput', () => {
  it('accepts an in-person Event, trimming its text', () => {
    expect(eventInput.parse({ ...valid, title: '  Tech Summit  ' })).toEqual(valid)
  })

  it('accepts an online Event without a description', () => {
    const online = { kind: 'online', url: 'https://meet.example.com/summit' } as const
    expect(eventInput.parse({ ...valid, description: undefined, location: online })).toMatchObject({
      description: '',
      location: online,
    })
  })

  it('accepts a start that has passed, if the end has not', () => {
    const range = { startsAt: new Date('2020-05-20T06:00:00Z'), endsAt: valid.endsAt }
    expect(eventInput.parse({ ...valid, ...range })).toMatchObject(range)
  })

  it('accepts times from the start of 1900 to the end of 9000', () => {
    const range = {
      startsAt: new Date('1900-01-01T00:00:00Z'),
      endsAt: new Date('9000-12-31T23:59:00Z'),
    }
    expect(eventInput.parse({ ...valid, ...range })).toMatchObject(range)
  })

  it.each([
    'UTC',
    'America/New_York',
    'Asia/Kolkata',
    'Etc/GMT+5',
  ])('accepts the time zone %s', (timeZone) => {
    expect(eventInput.parse({ ...valid, timeZone }).timeZone).toBe(timeZone)
  })

  it.each([
    ['a category over 60 characters', { category: 'a'.repeat(61) }, 'category'],
    ['a blank title', { title: '   ' }, 'title'],
    ['a title over 120 characters', { title: 'a'.repeat(121) }, 'title'],
    ['a description over 5000 characters', { description: 'a'.repeat(5001) }, 'description'],
    ['an end before the start', { endsAt: new Date('2099-03-29T07:59:00Z') }, 'endsAt'],
    [
      'an end that has passed',
      { startsAt: new Date('2020-05-20T06:00:00Z'), endsAt: new Date('2020-05-20T14:00:00Z') },
      'endsAt',
    ],
    ['an end equal to the start', { endsAt: valid.startsAt }, 'endsAt'],
    ['a start before 1900', { startsAt: new Date('1899-12-31T23:59:00Z') }, 'startsAt'],
    ['an end after 9000', { endsAt: new Date('9001-01-01T00:00:00Z') }, 'endsAt'],
    ['an unknown time zone', { timeZone: 'Mars/Olympus_Mons' }, 'timeZone'],
    ['a UTC offset instead of a time zone', { timeZone: '+02:00' }, 'timeZone'],
    ['a currency outside the list', { currency: 'JPY' }, 'currency'],
    ['no currency', { currency: undefined }, 'currency'],
    [
      'a venue without an address',
      { location: { kind: 'in_person', venueName: 'Megaron', address: ' ' } },
      'location',
    ],
    [
      'an http join link',
      { location: { kind: 'online', url: 'http://meet.example.com' } },
      'location',
    ],
    [
      'both a venue and a join link',
      {
        location: {
          kind: 'online',
          url: 'https://meet.example.com',
          venueName: 'Megaron',
          address: 'Athens',
        },
      },
      'location',
    ],
  ])('rejects %s', (_, change, field) => {
    const result = eventInput.safeParse({ ...valid, ...change })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([field])
  })
})
