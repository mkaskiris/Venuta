import { getOrCreateProfile } from '@venuta/core'
import { authed } from '#/orpc/procedures'
import { photoUrl } from './photo-url'

/** The signed-in Person: who the session says they are, shown with their Profile's name and photo. */
export const me = authed.handler(async ({ context }) => {
  const { id, email } = context.person
  const profile = await getOrCreateProfile(context.getDb(), context.person)
  return { id, email, name: profile.name, photoUrl: photoUrl(context, profile) }
})
