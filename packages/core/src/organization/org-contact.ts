import { z } from 'zod'

/** Lengths shared by the schemas and the Org forms. */
export const orgContactLimits = { supportEmailMax: 254, termsUrlMax: 1000 }

/** The address an Org's attendees write to for help. */
export const orgSupportEmail = z
  .string()
  .trim()
  .pipe(z.email().max(orgContactLimits.supportEmailMax))

/**
 * Where an Org hosts its terms: an https URL on its own site. Stripe Checkout links it from
 * a Markdown text of at most 1200 characters, where a bare `)` would end the link.
 */
export const orgTermsUrl = z
  .string()
  .trim()
  .pipe(z.url({ protocol: /^https$/, hostname: z.regexes.domain }))
  .transform((url) => new URL(url).href.replaceAll('(', '%28').replaceAll(')', '%29'))
  .pipe(z.string().max(orgContactLimits.termsUrlMax))
