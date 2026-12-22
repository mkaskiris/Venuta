import { MailError } from '../mail/mail-error.ts'
import type { EmailMessage, Mailer, MessageToEach, Recipient } from '../mail/mailer.ts'
import { sendToEachLimited } from '../mail/send-to-each.ts'

/** Test adapter: records sent messages instead of delivering them. */
export class InMemoryMailer implements Mailer {
  readonly sent: EmailMessage[] = []
  readonly #failing = new Set<string>()

  async send(message: EmailMessage): Promise<void> {
    if (message.to.some((address) => this.#failing.has(address.email))) {
      throw new MailError({ cause: 'rejected', status: 422 })
    }
    // A copy, as a provider has it once sent: later changes to the caller's bytes don't reach it.
    this.sent.push(structuredClone(message))
  }

  sendToEach<TRecipient extends Recipient>(
    message: MessageToEach,
    recipients: readonly TRecipient[],
  ) {
    return sendToEachLimited((copy) => this.send(copy), message, recipients, 10)
  }

  /** Makes the provider reject every later send to `email`. */
  failFor(email: string): void {
    this.#failing.add(email)
  }

  clear(): void {
    this.sent.length = 0
  }
}
