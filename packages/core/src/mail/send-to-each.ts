import { loggableFailure } from './mail-error.ts'
import type { EmailMessage, FailedRecipient, MessageToEach, Recipient } from './mailer.ts'

/**
 * `Mailer.sendToEach` for an adapter that sends one message at a time: `send`
 * runs for each recipient's copy, at most `limit` at once.
 */
export async function sendToEachLimited<TRecipient extends Recipient>(
  send: (message: EmailMessage) => Promise<void>,
  message: MessageToEach,
  recipients: readonly TRecipient[],
  limit: number,
): Promise<{ failed: FailedRecipient<TRecipient>[] }> {
  const failed: FailedRecipient<TRecipient>[] = []
  // One iterator shared by every worker, so each recipient is taken once.
  const queue = recipients.values()
  const worker = async () => {
    for (const recipient of queue) {
      const { email, name } = recipient
      try {
        await send({ ...message, to: [name === undefined ? { email } : { email, name }] })
      } catch (error) {
        failed.push({ recipient, failure: loggableFailure(error) })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, recipients.length) }, worker))
  return { failed }
}
