import { z } from 'zod'

/** Lengths shared by the schemas and the Org forms. */
export const orgContactLimits = { supportEmailMax: 254, termsUrlMax: 2048 }

/** The address an Org's attendees write to for help. */
export const orgSupportEmail = z
  .string()
  .trim()
  .pipe(z.email().max(orgContactLimits.supportEmailMax))

/** Where an Org hosts its terms: an https URL on its own site. */
export const orgTermsUrl = z
  .string()
  .trim()
  .pipe(
    z.url({ protocol: /^https$/, hostname: z.regexes.domain }).max(orgContactLimits.termsUrlMax),
  )
