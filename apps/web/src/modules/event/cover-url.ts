import type { ORPCContext } from '#/orpc/procedures'

/** About twice the width each place shows a cover at, for high-density screens. */
const widths = { page: 1280, card: 384 }

/** The URL of the cover stored under `key`, or null without one. */
export function coverUrl(context: ORPCContext, key: string | null, place: keyof typeof widths) {
  return key ? context.imageUrl(key, widths[place]) : null
}

/** `event` with its cover's URL for `place` instead of its key. */
export function withCoverUrl<TEvent extends { coverKey: string | null }>(
  context: ORPCContext,
  { coverKey, ...event }: TEvent,
  place: keyof typeof widths,
) {
  return { ...event, coverUrl: coverUrl(context, coverKey, place) }
}
