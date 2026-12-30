import { describe, expect, it } from 'vitest'
import { testBaseUrl, testImageUrl } from '#/testing/auth'
import { linkPreview, type SharedEvent } from './link-preview.server'

const productNight: SharedEvent = {
  title: 'Athens Product Night',
  slug: 'athens-product-night-abc234',
  status: 'published',
  startsAt: new Date('2027-05-07T16:00Z'),
  endsAt: new Date('2027-05-07T20:00Z'),
  timeZone: 'Europe/Athens',
  location: { kind: 'in_person', venueName: 'Technopolis', address: 'Pireos 100\nAthens' },
  coverKey: null,
  bannerKey: null,
  org: { name: 'Northwind Events' },
  ticketTypes: [
    { name: 'General', look: 'aurora', admits: { kind: 'event' } },
    { name: 'VIP', look: 'gold', admits: { kind: 'event' } },
  ],
}

const pictureUrlOf = (event: SharedEvent) =>
  linkPreview({ imageUrl: testImageUrl, baseUrl: testBaseUrl }, event).pictureUrl

describe("the address of an Event's picture", () => {
  it.each<[string, Partial<SharedEvent>]>([
    ['title', { title: 'Athens Product Day' }],
    ['start', { startsAt: new Date('2027-05-07T16:30Z') }],
    ['end', { endsAt: new Date('2027-05-07T21:00Z') }],
    ['time zone', { timeZone: 'Europe/Paris' }],
    ['venue', { location: { kind: 'in_person', venueName: 'Megaron', address: '' } }],
    ['format', { location: { kind: 'online' } }],
    ['banner', { bannerKey: 'org/banner/1' }],
    ['status', { status: 'cancelled' }],
    ['Org’s name', { org: { name: 'Southwind Events' } }],
    [
      'first Ticket Type’s look',
      { ticketTypes: [{ name: 'General', look: 'gold', admits: { kind: 'event' } }] },
    ],
    [
      'first Ticket Type’s name',
      { ticketTypes: [{ name: 'Standard', look: 'aurora', admits: { kind: 'event' } }] },
    ],
  ])('changes with the %s', (_, change) => {
    expect(pictureUrlOf({ ...productNight, ...change })).not.toBe(pictureUrlOf(productNight))
  })

  it('changes with the first Ticket Type’s days', () => {
    const forDay = (day: number): SharedEvent => ({
      ...productNight,
      endsAt: new Date('2027-05-08T20:00Z'),
      ticketTypes: [{ name: 'General', look: 'aurora', admits: { kind: 'days', days: [day] } }],
    })

    expect(pictureUrlOf(forDay(2))).not.toBe(pictureUrlOf(forDay(1)))
  })

  it('stays the same when only something the picture leaves out changes', () => {
    const [first] = productNight.ticketTypes
    const change = { coverKey: 'org/cover/1', ticketTypes: first ? [first] : [] }

    expect(pictureUrlOf({ ...productNight, ...change })).toBe(pictureUrlOf(productNight))
  })
})
