import type { EventLocation } from './event-input.ts'

/** When and where an Event happens. */
export type EventPlace = {
  startsAt: Date
  endsAt: Date
  timeZone: string
  location: EventLocation
}

type EventTimes = Omit<EventPlace, 'location'>

/** What attendees hear about after an edit: each part as it was, or null when it stayed the same. */
export type EventChange = {
  timesBefore: EventTimes | null
  locationBefore: EventLocation | null
}

/** How `after` differs from `before` in its times and location. */
export function changeOf({ location, ...times }: EventPlace, after: EventPlace): EventChange {
  const timesChanged =
    times.startsAt.getTime() !== after.startsAt.getTime() ||
    times.endsAt.getTime() !== after.endsAt.getTime() ||
    times.timeZone !== after.timeZone
  return {
    timesBefore: timesChanged ? times : null,
    locationBefore: sameLocation(location, after.location) ? null : location,
  }
}

function sameLocation(a: EventLocation, b: EventLocation) {
  if (a.kind === 'online') return b.kind === 'online' && a.url === b.url
  return b.kind === 'in_person' && a.venueName === b.venueName && a.address === b.address
}
