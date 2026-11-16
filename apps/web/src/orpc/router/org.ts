import { listOrgsOfPerson } from '@venuta/core'
import { authed, orgScoped } from '#/orpc/procedures'

export const org = {
  /** The Org at `orgSlug` and the caller's Member role in it. */
  get: orgScoped.handler(({ context }) => ({
    name: context.org.name,
    slug: context.org.slug,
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
