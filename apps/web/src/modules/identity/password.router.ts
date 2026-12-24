import { isAPIError } from 'better-auth/api'
import { z } from 'zod'
import { maxPasswordLength, minPasswordLength } from '#/auth/password'
import { errorsFor } from '#/lib/business-errors'
import { authed } from '#/orpc/procedures'

const settableForMs = 10 * 60 * 1000

export const password = {
  /**
   * Gives the signed-in Person their first password. Only soon after signing in, so whoever finds
   * a guest Buyer's open laptop can't add one. A session of a Person without a password came from
   * an emailed code, so its age is all there is to check.
   */
  set: authed
    .input(z.object({ password: z.string().min(minPasswordLength).max(maxPasswordLength) }))
    .errors(errorsFor('PASSWORD_ALREADY_SET', 'SIGN_IN_TOO_OLD'))
    .handler(async ({ context, input, errors }) => {
      if (Date.now() - context.signedInAt.getTime() >= settableForMs) throw errors.SIGN_IN_TOO_OLD()
      try {
        await context
          .getAuth()
          .api.setPassword({ body: { newPassword: input.password }, headers: context.headers })
      } catch (error) {
        if (isAPIError(error) && error.body?.code === 'PASSWORD_ALREADY_SET') {
          throw errors.PASSWORD_ALREADY_SET()
        }
        throw error
      }
    }),
}
