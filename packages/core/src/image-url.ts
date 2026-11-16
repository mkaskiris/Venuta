import { z } from 'zod'

/** Maximum length of an image URL, shared by the schema and the forms. */
export const imageUrlLimits = { max: 2048 }

/**
 * A link to an image, such as a Profile photo or an Org logo: an http or https
 * URL. http is allowed because images come from Google sign-in, uploads and,
 * locally, an S3 mock on http://localhost.
 */
export const imageUrl = z.url({ protocol: /^https?$/ }).max(imageUrlLimits.max)
