import type { ORPCContext } from '#/orpc/procedures'

/** Twice the largest size a Profile's or Performer's photo is shown at, for high-density screens. */
const photoWidth = 256

/** The URL of a Profile's or Performer's photo, or null when it has none. */
export function photoUrl(context: ORPCContext, { photoKey }: { photoKey: string | null }) {
  return photoKey ? context.imageUrl(photoKey, photoWidth) : null
}

/** `shown` with its photo's URL instead of its key. */
export function withPhotoUrl<T extends { photoKey: string | null }>(
  context: ORPCContext,
  { photoKey, ...shown }: T,
) {
  return { ...shown, photoUrl: photoUrl(context, { photoKey }) }
}
