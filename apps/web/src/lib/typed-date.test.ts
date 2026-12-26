import { Temporal } from 'temporal-polyfill'
import { describe, expect, it } from 'vitest'
import { formatDate, heldDate, movedEnd, readDate, readTime } from './typed-date'

const read = (text: string, from = '2026-12-26') =>
  readDate(text, Temporal.PlainDate.from(from))?.toString() ?? null

describe('readDate: a typed date', () => {
  it.each([
    ['3 mar 2028', '2028-03-03'],
    ['March 7', '2027-03-07'],
    ['8th March', '2027-03-08'],
    ['6/3/2028', '2028-03-06'],
    ['2028-03-05', '2028-03-05'],
    ['Fri, 3 Mar 2028', '2028-03-03'],
    ['wednesday 1st september 2027', '2027-09-01'],
    ['Sept. 1, 2027', '2027-09-01'],
    ['6.3.28', '2028-03-06'],
    ['26 dec', '2026-12-26'],
    ['25 dec', '2027-12-25'],
    ['29 feb', '2028-02-29'],
    ['20 may 0202', '0202-05-20'],
    ['20266-05-20', '+020266-05-20'],
  ])('reads "%s" as %s', (text, date) => {
    expect(read(text)).toBe(date)
  })

  it.each([
    '',
    'soon',
    '31 feb',
    '29 feb 2027',
    '3/13/2028',
    '3 marhc',
    '3 ma',
    '3 mar 202',
    '0/3/2028',
    'march 2028',
    '12',
  ])('refuses "%s"', (text) => {
    expect(read(text)).toBeNull()
  })

  it('counts a date without a year from the date given', () => {
    expect(read('2 jan', '2030-06-01')).toBe('2031-01-02')
  })
})

describe('readTime: a typed time', () => {
  it.each([
    ['18:45', '18:45'],
    ['1845', '18:45'],
    ['7', '07:00'],
    ['6:50pm', '18:50'],
    ['645', '06:45'],
    ['12 am', '00:00'],
    ['12pm', '12:00'],
    ['9 p.m.', '21:00'],
    ['18.30', '18:30'],
  ])('reads "%s" as %s', (text, time) => {
    expect(readTime(text)).toBe(time)
  })

  it.each(['', '24:00', '18:60', '13pm', '0am', '18:5', 'noon'])('refuses "%s"', (text) => {
    expect(readTime(text)).toBeNull()
  })
})

it('writes a date out in full, day first', () => {
  expect(formatDate(Temporal.PlainDate.from('2028-03-03'))).toBe('Fri, 3 Mar 2028')
})

it.each(['', '31 feb', '2028-02-31', '20280305'])('holds no date in "%s"', (value) => {
  expect(heldDate(value)).toBeNull()
})

describe('movedEnd: the end once the start changes', () => {
  it.each([
    ['later', '2027-03-05 17:00', '2027-03-03 15:00', '2027-03-30 15:00', '2027-04-01 17:00'],
    [
      'earlier, over a year',
      '2028-01-01 9:00',
      '2027-12-31 8:00',
      '2026-02-27 8:00',
      '2026-02-28 09:00',
    ],
    [
      'past midnight',
      '2027-12-31 17:00',
      '2027-12-31 15:00',
      '2027-12-31 22:30',
      '2028-01-01 00:30',
    ],
    [
      'back over midnight',
      '2027-03-01 00:30',
      '2027-02-28 22:30',
      '2027-02-28 15:00',
      '2027-02-28 17:00',
    ],
    [
      'by date and time together',
      '2027-03-03 17:00',
      '2027-03-03 15:00',
      '2027-03-04 14:00',
      '2027-03-04 16:00',
    ],
    [
      'by the date alone while the time is mistyped',
      '2027-03-03 17:00',
      '2027-03-03 15:00',
      '2027-03-04 25:00',
      '2027-03-04 17:00',
    ],
    [
      'by the time alone while the date is cleared',
      '2027-03-03 17:00',
      '2027-03-03 15:00',
      ' 16:00',
      '2027-03-03 18:00',
    ],
    [
      'nowhere while its date is none',
      '? 17:00',
      '2027-03-03 15:00',
      '2027-03-04 16:00',
      '? 17:00',
    ],
    [
      'only its date while its time is none',
      '2027-03-03 ?',
      '2027-03-03 15:00',
      '2027-03-04 16:00',
      '2027-03-04 ?',
    ],
    [
      'nowhere past the last date',
      '+275760-09-12 17:00',
      '2027-03-03 15:00',
      '2027-03-08 15:00',
      '+275760-09-12 17:00',
    ],
  ])('moves %s', (_, end, from, to, moved) => {
    const held = (text: string) => {
      const [date = '', time = ''] = text.split(' ')
      return { date, time }
    }
    expect(movedEnd(held(end), held(from), held(to))).toEqual(held(moved))
  })
})
