import { getProfile } from '@venuta/core'
import { authed } from '#/orpc/procedures'

/** The signed-in Person: who the session says they are, shown with their Profile's name and photo. */
export const me = authed.handler(async ({ context }) => {
  const { id, email } = context.person
  const { name, avatarUrl } = await getProfile(context.getDb(), id)
  return { id, email, name, avatarUrl }
})
