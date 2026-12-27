import type { ImageUrl } from '@venuta/core'
import type { EventImageSlot } from '@venuta/core/rules'

/** About twice the width each place shows an image at, for high-density screens. */
const widths = { page: 1280, card: 384, ticket: 768 }
type Place = keyof typeof widths
type Images = { imageUrl: ImageUrl }

function imageUrl(context: Images, key: string | null, place: Place) {
  return key ? context.imageUrl(key, widths[place]) : null
}

/** Where an Event's manage page shows the image in each slot. */
const managedPlaces = { cover: 'page', banner: 'ticket' } as const satisfies Record<
  EventImageSlot,
  Place
>

export function managedImageUrl(context: Images, slot: EventImageSlot, key: string | null) {
  return imageUrl(context, key, managedPlaces[slot])
}

/** `event` with its cover's URL for `place` instead of its key. */
export function withCoverUrl<TEvent extends { coverKey: string | null }>(
  context: Images,
  { coverKey, ...event }: TEvent,
  place: Place,
) {
  return { ...event, coverUrl: imageUrl(context, coverKey, place) }
}

/** `event` with its images' URLs instead of their keys, the cover's for `coverPlace`. */
export function withImageUrls<TEvent extends { coverKey: string | null; bannerKey: string | null }>(
  context: Images,
  { bannerKey, ...event }: TEvent,
  coverPlace: Place = managedPlaces.cover,
) {
  return {
    ...withCoverUrl(context, event, coverPlace),
    bannerUrl: imageUrl(context, bannerKey, 'ticket'),
  }
}
