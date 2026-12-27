import {
  type EmailAddress,
  type EmailMessage,
  MailError,
  type Mailer,
  type MessageToEach,
  type Recipient,
  sendToEachLimited,
} from '@venuta/core'
import { encodedAttachments } from './attachments.ts'
import { postMessage } from './post-message.ts'

export interface ResendMailerOptions {
  apiKey: string
  /** Resend's limit for the team, shared by all its API keys. Defaults to Resend's default, 10. */
  requestsPerSecond?: number
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch
}

const attemptsWhenRateLimited = 3

/**
 * Production adapter: sends through Resend's HTTP API, one message per request,
 * starting requests no faster than `requestsPerSecond`.
 */
export class ResendMailer implements Mailer {
  readonly #apiKey: string
  readonly #fetch: typeof fetch
  readonly #msBetweenRequests: number
  /** When the next request may start; a 429's `Retry-After` pushes it back. */
  #nextRequestAt = 0

  constructor(options: ResendMailerOptions) {
    this.#apiKey = options.apiKey
    this.#msBetweenRequests = 1000 / (options.requestsPerSecond ?? 10)
    // Wrapped so the global fetch isn't called with `this` = ResendMailer
    // (Workers throw "Illegal invocation").
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init))
  }

  async send(message: EmailMessage): Promise<void> {
    const body = JSON.stringify({
      from: toResend(message.from),
      to: message.to.map(toResend),
      reply_to: message.replyTo && toResend(message.replyTo),
      subject: message.subject,
      html: message.html,
      text: message.text,
      attachments: encodedAttachments(message)?.map((attachment) => ({
        filename: attachment.filename,
        content_type: attachment.contentType,
        content_id: attachment.contentId,
        content: attachment.content,
      })),
    })

    for (let attempt = 1; ; attempt++) {
      await this.#waitForTurn()
      const response = await postMessage(this.#fetch, 'https://api.resend.com/emails', {
        headers: {
          authorization: `Bearer ${this.#apiKey}`,
          'content-type': 'application/json',
          // Resend answers 403 without one, and Workers' fetch doesn't add it.
          'user-agent': 'venuta',
        },
        body,
      })
      if (response.ok) return

      if (response.status === 429) {
        // Every 429 holds back the other copies, even when this one has no attempts left.
        const retryAfterSeconds = Number(response.headers.get('retry-after')) || 1
        this.#nextRequestAt = Math.max(this.#nextRequestAt, Date.now() + retryAfterSeconds * 1000)
        if (attempt < attemptsWhenRateLimited) continue
      }
      throw new MailError({ cause: 'rejected', status: response.status })
    }
  }

  // Resend's batch endpoint takes no attachments, so each copy is its own send.
  sendToEach<TRecipient extends Recipient>(
    message: MessageToEach,
    recipients: readonly TRecipient[],
  ) {
    return sendToEachLimited((copy) => this.send(copy), message, recipients, 2)
  }

  // Rechecks after each sleep: another request may have taken the turn, or a 429 pushed it back.
  async #waitForTurn() {
    for (let wait = this.#nextRequestAt - Date.now(); wait > 0; ) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      wait = this.#nextRequestAt - Date.now()
    }
    this.#nextRequestAt = Date.now() + this.#msBetweenRequests
  }
}

/** `"Name" <email>`, quoted so a comma or angle bracket in the name can't split the address. */
function toResend({ email, name }: EmailAddress) {
  return name ? `"${name.replace(/["\\]/g, '\\$&')}" <${email}>` : email
}
