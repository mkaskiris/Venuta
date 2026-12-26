import { Temporal } from 'temporal-polyfill'
import { getLocale } from '#/paraglide/runtime'

/** What each `date` is called in the page's locale, in lower case. */
const namesOf = (dates: Temporal.PlainDate[], unit: 'month' | 'weekday') =>
  dates.map((date) => date.toLocaleString(getLocale(), { [unit]: 'long' }).toLowerCase())
const monthNames = () =>
  namesOf(
    Array.from({ length: 12 }, (_, month) => new Temporal.PlainDate(2024, month + 1, 1)),
    'month',
  )
const weekdayNames = () =>
  namesOf(
    Array.from({ length: 7 }, (_, day) => new Temporal.PlainDate(2024, 1, day + 1)),
    'weekday',
  )

const day = String.raw`(?<day>\d{1,2})(?:st|nd|rd|th)?`
const month = String.raw`(?<month>\p{L}{3,})\.?`
const year = String.raw`(?:[\s,./-]+(?<year>\d{2}|\d{4,6}))?`
const patterns = [
  /^(?<year>\d{4,6})-(?<month>\d{1,2})-(?<day>\d{1,2})$/,
  // Day first, as Venuta writes dates.
  new RegExp(String.raw`^(?<day>\d{1,2})[\s./-]+(?<month>\d{1,2})${year}$`),
  new RegExp(String.raw`^${day}[\s./-]*${month}${year}$`, 'u'),
  new RegExp(String.raw`^${month}[\s./-]*${day}${year}$`, 'u'),
]

function dateOn(year: number, month: number, day: number) {
  try {
    return Temporal.PlainDate.from({ year, month, day }, { overflow: 'reject' })
  } catch {
    return null
  }
}

/**
 * The date someone typed, such as "3 mar 2028", "March 7" or "6/3/2028", or null for text that isn't
 * one. Without a year it is the next time that date comes up, counted from `from`.
 */
export function readDate(text: string, from: Temporal.PlainDate) {
  let typed = text.trim().toLowerCase()
  const first = typed.match(/^(\p{L}{3,})\.?,?\s+/u)
  if (first && weekdayNames().some((name) => name.startsWith(first[1] ?? '')))
    typed = typed.slice(first[0].length)

  const parts = patterns.map((pattern) => typed.match(pattern)?.groups).find(Boolean)
  if (!parts?.day || !parts.month) return null
  const day = Number(parts.day)
  const named = parts.month
  const month = /\d/.test(named)
    ? Number(named)
    : monthNames().findIndex((name) => name.startsWith(named)) + 1
  if (parts.year)
    return dateOn(Number(parts.year) + (parts.year.length === 2 ? 2000 : 0), month, day)
  // 29 February is up to eight years away.
  for (let year = from.year; year <= from.year + 8; year++) {
    const date = dateOn(year, month, day)
    if (date && Temporal.PlainDate.compare(date, from) >= 0) return date
  }
  return null
}

/** The time someone typed, such as "18:45", "1845", "7" or "6:50pm", as `HH:mm`, or null. */
export function readTime(text: string) {
  const parts = text
    .trim()
    .toLowerCase()
    .match(/^(\d{1,2})[:.]?(\d{2})?\s*(?:([ap])\.?m?\.?)?$/)
  if (!parts) return null
  const [, typedHour, minute = '00', half] = parts
  let hour = Number(typedHour)
  if (half) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (half === 'p' ? 12 : 0)
  }
  return hour < 24 && Number(minute) < 60 ? `${String(hour).padStart(2, '0')}:${minute}` : null
}

/** The date a date field holds, or null while it is blank or holds text that isn't a date. */
export function heldDate(value: string) {
  // Temporal reads more forms than the field writes, such as 20280305.
  if (!/^([+-]\d{6}|\d{4})-\d{2}-\d{2}$/.test(value)) return null
  try {
    return Temporal.PlainDate.from(value)
  } catch {
    return null
  }
}

/** `date` in full, such as "Fri, 3 Mar 2028", in the page's locale. */
export function formatDate(date: Temporal.PlainDate) {
  const part = (options: Intl.DateTimeFormatOptions) => date.toLocaleString(getLocale(), options)
  return `${part({ weekday: 'short' })}, ${date.day} ${part({ month: 'short' })} ${date.year}`
}

interface HeldDateTime {
  date: string
  time: string
}

/** `end` moved by as much as the start. What can't be read hasn't moved, and an end that can't stays. */
export function movedEnd(end: HeldDateTime, from: HeldDateTime, to: HeldDateTime): HeldDateTime {
  const endDate = heldDate(end.date)
  if (!endDate) return end
  const [dateBefore, dateAfter] = [heldDate(from.date), heldDate(to.date)]
  const [timeBefore, timeAfter] = [readTime(from.time), readTime(to.time)]
  const endTime = readTime(end.time)
  const days = dateBefore && dateAfter ? dateBefore.until(dateAfter).days : 0
  const minutes =
    timeBefore && timeAfter
      ? Temporal.PlainTime.from(timeBefore).until(timeAfter).total('minutes')
      : 0
  try {
    if (!endTime) return { date: endDate.add({ days }).toString(), time: end.time }
    // In two steps: a duration can't mix days forward with minutes back.
    const moved = endDate.toPlainDateTime(endTime).add({ days }).add({ minutes })
    return {
      date: moved.toPlainDate().toString(),
      time: moved.toPlainTime().toString({ smallestUnit: 'minute' }),
    }
  } catch {
    // Past the last date Temporal can hold.
    return end
  }
}
