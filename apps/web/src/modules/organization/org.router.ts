import { listOrgsOfPerson } from '@venuta/core'
import { authed, orgScoped } from '#/orpc/procedures'

export const org = {
  /** The Org at `orgSlug` and the caller's Member role in it. */
  get: orgScoped.handler(({ context }) => ({
    id: context.org.id,
    name: context.org.name,
    slug: context.org.slug,
    logo: context.org.logo,
    supportEmail: context.org.supportEmail,
    termsUrl: context.org.termsUrl,
    role: context.role,
  })),

  /** The caller's Orgs, for the Org switcher. */
  list: authed.handler(async ({ context }) =>
    (await listOrgsOfPerson(context.getDb(), context.person.id)).map(({ name, slug }) => ({
      name,
      slug,
    })),
  ),
}
