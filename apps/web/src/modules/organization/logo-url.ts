import type { Org } from '@venuta/core'
import type { ORPCContext } from '#/orpc/procedures'

/** Twice the largest size an Org logo is shown at, for high-density screens. */
const logoWidth = 256

/** The URL of the Org's logo, or null when it has none. */
export function logoUrl(context: ORPCContext, { logo }: Pick<Org, 'logo'>) {
  return logo ? context.imageUrl(logo, logoWidth) : null
}
