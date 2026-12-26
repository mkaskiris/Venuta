import { Temporal } from 'temporal-polyfill'

// Chrome lists these under the name the city had before.
const renamed: Partial<Record<string, string>> = {
  'Africa/Asmera': 'Asmara',
  'America/Godthab': 'Nuuk',
  'Asia/Calcutta': 'Kolkata',
  'Asia/Katmandu': 'Kathmandu',
  'Asia/Rangoon': 'Yangon',
  'Asia/Saigon': 'Ho Chi Minh',
  'Atlantic/Faeroe': 'Faroe',
  'Europe/Kiev': 'Kyiv',
}

/** "New York" for America/New_York. */
export const cityOf = (timeZone: string) =>
  renamed[timeZone] ?? timeZone.slice(timeZone.lastIndexOf('/') + 1).replaceAll('_', ' ')

/** `timeZone`'s offset at `wallClock` (`YYYY-MM-DDTHH:mm`) there, or now when that isn't a time: "GMT+5:30". */
export function offsetAt(timeZone: string, wallClock: string) {
  let at: Temporal.ZonedDateTime
  try {
    at = Temporal.PlainDateTime.from(wallClock).toZonedDateTime(timeZone)
  } catch {
    at = Temporal.Now.zonedDateTimeISO(timeZone)
  }
  const [hours = '', minutes] = at.offset.split(':')
  if (Number(hours) === 0 && minutes === '00') return 'GMT'
  const shown = `GMT${hours[0]}${Number(hours.slice(1))}`
  return minutes === '00' ? shown : `${shown}:${minutes}`
}

/** `timeZone` as the search lists it, with its offset at `wallClock`. */
export function describeZone(timeZone: string, wallClock: string) {
  return {
    timeZone,
    city: cityOf(timeZone),
    region: timeZone.split('/').slice(0, -1).join(', ').replaceAll('_', ' '),
    offset: offsetAt(timeZone, wallClock),
  }
}

type Zone = ReturnType<typeof describeZone>

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s_/,]+/g, ' ')
    .trim()

/** The `zones` whose city, region or offset holds `search`, those whose city starts with it first. */
export function searchZones(zones: Zone[], search: string) {
  const sought = plain(search)
  const found = zones.filter(({ timeZone, city, region, offset }) =>
    [city, region, timeZone, offset].some((text) => plain(text).includes(sought)),
  )
  const startsWith = (zone: Zone) => plain(zone.city).startsWith(sought)
  return [...found.filter(startsWith), ...found.filter((zone) => !startsWith(zone))]
}
