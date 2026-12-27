import { guestEmailSend } from '@venuta/core'
import type { Auth } from '#/auth/auth.server'
import type { RecordGuestEmail } from '#/modules/event/send-after-commit'
import type { ORPCContext } from '#/orpc/procedures'

export function guestEmailRecorder(auth: Auth): RecordGuestEmail {
  return async (email) => {
    const { internalAdapter } = await auth.$context
    await internalAdapter.createVerificationValue(guestEmailSend(email))
  }
}

export function guestDelivery(context: ORPCContext) {
  return {
    ...context,
    db: context.getDb(),
    recordGuestEmail: guestEmailRecorder(context.getAuth()),
  }
}
