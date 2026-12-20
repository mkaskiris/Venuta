import { getOrCreateProfile } from '@venuta/core'
import { authed } from '#/orpc/procedures'

/** The signed-in Person: who the session says they are, shown with their Profile's name. */
export const me = authed.handler(async ({ context }) => {
  const { id, email } = context.person
  const { name } = await getOrCreateProfile(context.getDb(), context.person)
  return { id, email, name }
})
