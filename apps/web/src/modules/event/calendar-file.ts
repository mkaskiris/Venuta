import { type Event, icsCalendar } from '@venuta/core'

export function ticketsUrl(slug: string, baseUrl: string) {
  return new URL(`/my-tickets?event=${slug}`, baseUrl).toString()
}

/** Where `location` is, as one line. */
export function placeOf(location: Event['location']) {
  return location.kind === 'online' ? location.url : `${location.venueName}, ${location.address}`
}

/** `event` as an .ics file. The same UID and a growing SEQUENCE make a calendar app update its entry. */
export function calendarFile(
  event: Pick<
    Event,
    'id' | 'title' | 'description' | 'startsAt' | 'endsAt' | 'version' | 'slug' | 'location'
  >,
  baseUrl: string,
) {
  const content = icsCalendar({
    uid: `${event.id}@${new URL(baseUrl).host}`,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: placeOf(event.location),
    url: ticketsUrl(event.slug, baseUrl),
    stamp: new Date(),
    sequence: event.version,
  })
  return { filename: `${event.slug}.ics`, contentType: 'text/calendar', content }
}
