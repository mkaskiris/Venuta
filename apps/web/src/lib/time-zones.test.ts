import { describe, expect, it } from 'vitest'
import { describeZone, offsetAt, searchZones } from './time-zones'

describe("offsetAt: a time zone's offset on a date", () => {
  it.each([
    ['Europe/Athens', '2027-01-12T18:00', 'GMT+2'],
    ['Europe/Athens', '2027-07-12T18:00', 'GMT+3'],
    // The clocks go forward at 03:00 on 28 March 2027.
    ['Europe/Athens', '2027-03-28T02:59', 'GMT+2'],
    ['Europe/Athens', '2027-03-28T04:00', 'GMT+3'],
    ['America/New_York', '2027-01-12T18:00', 'GMT-5'],
    ['America/St_Johns', '2027-01-12T18:00', 'GMT-3:30'],
    ['Asia/Kolkata', '2027-01-12T18:00', 'GMT+5:30'],
    ['Africa/Accra', '2027-01-12T18:00', 'GMT'],
  ])('%s at %s is %s', (timeZone, wallClock, offset) => {
    expect(offsetAt(timeZone, wallClock)).toBe(offset)
  })

  it('is the offset now while there is no start date', () => {
    expect(offsetAt('Asia/Kolkata', 'T18:00')).toBe('GMT+5:30')
  })
})

describe('searchZones', () => {
  const zones = [
    'America/Argentina/Buenos_Aires',
    'America/New_York',
    'America/Sao_Paulo',
    'Asia/Calcutta',
    'Asia/Riyadh',
    'Europe/Athens',
    'Europe/Kiev',
  ].map((zone) => describeZone(zone, '2027-01-12T18:00'))

  it.each([
    ['new y', ['America/New_York']],
    ['New_York', ['America/New_York']],
    ['buenos', ['America/Argentina/Buenos_Aires']],
    ['são', ['America/Sao_Paulo']],
    ['kolkata', ['Asia/Calcutta']],
    ['kyiv', ['Europe/Kiev']],
    ['kiev', ['Europe/Kiev']],
    ['europe', ['Europe/Athens', 'Europe/Kiev']],
    ['gmt+5:30', ['Asia/Calcutta']],
    ['nowhere', []],
  ])('finds "%s"', (search, found) => {
    expect(searchZones(zones, search).map(({ timeZone }) => timeZone)).toEqual(found)
  })
  it('lists the cities that start with the search first', () => {
    expect(searchZones(zones, 'a').map(({ city }) => city)[0]).toBe('Athens')
  })
})
