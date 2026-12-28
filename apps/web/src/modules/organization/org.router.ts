import { ORPCError } from '@orpc/server'
import { listOrgsOfPerson, setOrgLogo } from '@venuta/core'
import { z } from 'zod'
import { canEditOrg } from '#/auth/roles'
import { errorsFor, orThrow } from '#/lib/business-errors'
import { authed, orgScoped, orgScopedWith } from '#/orpc/procedures'
import { logoUrl } from './logo-url'

export const org = {
  /** The Org at `orgSlug` and the caller's Member role in it. */
  get: orgScoped.handler(({ context }) => ({
    id: context.org.id,
    name: context.org.name,
    slug: context.org.slug,
    supportEmail: context.org.supportEmail,
    termsUrl: context.org.termsUrl,
    logoUrl: logoUrl(context, context.org),
    role: context.role,
  })),

  /** The caller's Orgs and Member role in each, for the Org switcher and home. */
  list: authed.handler(async ({ context }) =>
    (await listOrgsOfPerson(context.getDb(), context.person.id)).map(({ name, slug, role }) => ({
      name,
      slug,
      role,
    })),
  ),

  /** Sets the Org's logo to `file`, or removes it when null. Owners and admins only. */
  setLogo: orgScopedWith({ file: z.file().nullable() })
    .errors(errorsFor('IMAGE_TOO_LARGE', 'IMAGE_UNSUPPORTED', 'IMAGE_TOO_MANY_PIXELS'))
    .handler(async ({ context, input, errors }) => {
      if (!canEditOrg(context.role)) throw new ORPCError('FORBIDDEN')
      const saved = await setOrgLogo(
        context.getDb(),
        context.imageStore,
        context.org.id,
        input.file,
      )
      return { logoUrl: logoUrl(context, { logo: orThrow(saved, errors) }) }
    }),
}
