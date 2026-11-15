import { getProfile, profileInput, updateProfile } from '@venuta/core'
import { authed } from '#/orpc/procedures'

/** The signed-in Person's own Profile. There is no way to name another Person's. */
export const profile = {
  get: authed.handler(({ context }) => getProfile(context.getDb(), context.person.id)),

  update: authed
    .input(profileInput)
    .handler(({ context, input }) => updateProfile(context.getDb(), context.person.id, input)),
}
