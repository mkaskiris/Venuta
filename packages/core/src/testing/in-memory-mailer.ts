import type { EmailMessage, Mailer, MessageToEach, Recipient } from '../mail/mailer.ts'
import { sendToEachLimited } from '../mail/send-to-each.ts'

/** Test adapter: records sent messages instead of delivering them. */
export class InMemoryMailer implements Mailer {
  readonly sent: EmailMessage[] = []
  readonly #failing = new Set<string>()

  async send(message: EmailMessage): Promise<void> {
    const failing = message.to.find((address) => this.#failing.has(address.email))
    if (failing) throw new Error(`Sending to ${failing.email} failed`)
    // A copy, as a provider has it once sent: later changes to the caller's bytes don't reach it.
    this.sent.push(structuredClone(message))
  }

  sendToEach<TRecipient extends Recipient>(
    message: MessageToEach,
    recipients: readonly TRecipient[],
  ) {
    return sendToEachLimited((copy) => this.send(copy), message, recipients, 10)
  }

  /** Makes every later send to `email` fail. */
  failFor(email: string): void {
    this.#failing.add(email)
  }

  clear(): void {
    this.sent.length = 0
  }
}
