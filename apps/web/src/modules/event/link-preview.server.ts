import { createHash } from 'node:crypto'
import type { findPublishedEvent, ImageUrl } from '@venuta/core'
import { withImageUrls } from '#/modules/event/event-image-url'
import { rangeInZone, ticketDay } from '#/modules/event/when-and-where.server'
import { m } from '#/paraglide/messages'

type PublishedEvent = NonNullable<Awaited<ReturnType<typeof findPublishedEvent>>>

/** What a shared link needs of an Event. Its `location` holds no join link, so no preview can show it. */
export type SharedEvent = Pick<
  PublishedEvent,
  | 'title'
  | 'slug'
  | 'status'
  | 'startsAt'
  | 'endsAt'
  | 'timeZone'
  | 'location'
  | 'coverKey'
  | 'bannerKey'
> & {
  org: Pick<PublishedEvent['org'], 'name'>
  ticketTypes: Pick<PublishedEvent['ticketTypes'][number], 'name' | 'look' | 'admits'>[]
}

/** Everything the Event's picture shows. Its version is a hash of this, so whatever is drawn must come from here. */
export type EventPicture = ReturnType<typeof eventPicture>

export function eventPicture(context: { imageUrl: ImageUrl }, event: SharedEvent) {
  const { location, status, title, org } = event
  const [ticketType] = event.ticketTypes
  return {
    title,
    cancelled: status === 'cancelled',
    when: rangeInZone(event),
    place: location.kind === 'online' ? m.events_location_online() : location.venueName,
    ticket: {
      ...ticketDay({ admits: ticketType?.admits ?? { kind: 'event' }, sessions: [] }, event),
      orgName: org.name,
      ticketType: ticketType?.name ?? '',
      look: ticketType?.look ?? 'aurora',
      bannerUrl: withImageUrls(context, event).bannerUrl,
    },
  }
}

export function eventPicturePath(slug: string, picture: EventPicture) {
  const version = createHash('sha256').update(JSON.stringify(picture)).digest('hex').slice(0, 16)
  return `/events/${slug}/picture.png?v=${version}`
}

/** What apps show of a link to the Event's public page, or to that of its `performer`. */
export function linkPreview(
  context: { imageUrl: ImageUrl; baseUrl: string },
  event: SharedEvent,
  performer?: { id: string; name: string },
) {
  const picture = eventPicture(context, event)
  const { when, place, cancelled } = picture
  const title = performer
    ? m.link_preview_performer({ name: performer.name, title: event.title })
    : event.title
  const page = `/events/${event.slug}`
  const absolute = (path: string) => new URL(path, context.baseUrl).toString()
  return {
    title: cancelled ? m.link_preview_cancelled({ title }) : title,
    description: m.link_preview_description({ when, place, org: event.org.name }),
    url: absolute(performer ? `${page}/line-up/${performer.id}` : page),
    pictureUrl: absolute(eventPicturePath(event.slug, picture)),
    pictureAlt: m.link_preview_picture_alt({ title: event.title, when, place }),
  }
}
