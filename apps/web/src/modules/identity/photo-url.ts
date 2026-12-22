import type { Profile } from '@venuta/core'
import type { ORPCContext } from '#/orpc/procedures'

/** Twice the largest size a Profile photo is shown at, for high-density screens. */
const photoWidth = 256

/** The URL of the Profile's photo, or null when it has none. */
export function photoUrl(context: ORPCContext, { photoKey }: Pick<Profile, 'photoKey'>) {
  return photoKey ? context.imageUrl(photoKey, photoWidth) : null
}
