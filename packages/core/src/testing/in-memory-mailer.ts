import type { EmailMessage, Mailer } from '../mail/mailer.ts'

/** Test adapter: records sent messages instead of delivering them. */
export class InMemoryMailer implements Mailer {
  readonly sent: EmailMessage[] = []

  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message)
  }

  clear(): void {
    this.sent.length = 0
  }
}
