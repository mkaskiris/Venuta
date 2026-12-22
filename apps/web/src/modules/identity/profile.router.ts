import {
  getOrCreateProfile,
  type Profile,
  profileInput,
  setProfilePhoto,
  updateProfile,
} from '@venuta/core'
import { z } from 'zod'
import { errorsFor, orThrow } from '#/lib/business-errors'
import { authed, type ORPCContext } from '#/orpc/procedures'
import { photoUrl } from './photo-url'

function shown(context: ORPCContext, profile: Profile) {
  const { photoKey: _, ...fields } = profile
  return { ...fields, photoUrl: photoUrl(context, profile) }
}

/** The signed-in Person's own Profile. There is no way to name another Person's. */
export const profile = {
  get: authed.handler(async ({ context }) =>
    shown(context, await getOrCreateProfile(context.getDb(), context.person)),
  ),

  update: authed
    .input(profileInput)
    .handler(async ({ context, input }) =>
      shown(context, await updateProfile(context.getDb(), context.person.id, input)),
    ),

  /** Sets the Profile photo to `file`, or removes it when null. */
  setPhoto: authed
    .input(z.object({ file: z.file().nullable() }))
    .errors(errorsFor('IMAGE_TOO_LARGE', 'IMAGE_UNSUPPORTED', 'IMAGE_TOO_MANY_PIXELS'))
    .handler(async ({ context, input, errors }) => {
      const saved = await setProfilePhoto(
        context.getDb(),
        context.imageStore,
        context.person.id,
        input.file,
      )
      return { photoUrl: photoUrl(context, orThrow(saved, errors)) }
    }),
}
