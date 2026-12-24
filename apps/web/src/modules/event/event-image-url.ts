import type { EventImageSlot } from '@venuta/core/rules'
import type { ORPCContext } from '#/orpc/procedures'

/** About twice the width each place shows an image at, for high-density screens. */
const widths = { page: 1280, card: 384, ticket: 768 }
type Place = keyof typeof widths

function imageUrl(context: ORPCContext, key: string | null, place: Place) {
  return key ? context.imageUrl(key, widths[place]) : null
}

/** Where an Event's manage page shows the image in each slot. */
const managedPlaces = { cover: 'page', banner: 'ticket' } as const satisfies Record<
  EventImageSlot,
  Place
>

/** The URL of the image stored under `key` in `slot`, for the Event's manage page. */
export function managedImageUrl(context: ORPCContext, slot: EventImageSlot, key: string | null) {
  return imageUrl(context, key, managedPlaces[slot])
}

/** `event` with its cover's URL for `place` instead of its key. */
export function withCoverUrl<TEvent extends { coverKey: string | null }>(
  context: ORPCContext,
  { coverKey, ...event }: TEvent,
  place: Place,
) {
  return { ...event, coverUrl: imageUrl(context, coverKey, place) }
}

/** `event` with its images' URLs instead of their keys, the cover's for `coverPlace`. */
export function withImageUrls<TEvent extends { coverKey: string | null; bannerKey: string | null }>(
  context: ORPCContext,
  { bannerKey, ...event }: TEvent,
  coverPlace: Place = managedPlaces.cover,
) {
  return {
    ...withCoverUrl(context, event, coverPlace),
    bannerUrl: imageUrl(context, bannerKey, 'ticket'),
  }
}
