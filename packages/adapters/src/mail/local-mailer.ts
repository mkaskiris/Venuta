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

export interface LocalMailerOptions {
  /** Mailpit base URL, e.g. http://localhost:8025 */
  baseUrl: string
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch
}

/**
 * Dev/preview adapter: delivers mail to a local Mailpit inbox through its HTTP
 * API (SMTP is awkward from Workers). View messages at `baseUrl` in a browser.
 */
export class LocalMailer implements Mailer {
  readonly #baseUrl: string
  readonly #fetch: typeof fetch

  constructor(options: LocalMailerOptions) {
    this.#baseUrl = options.baseUrl.replace(/\/$/, '')
    // Wrapped so the global fetch isn't called with `this` = LocalMailer
    // (Workers throw "Illegal invocation").
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init))
  }

  async send(message: EmailMessage): Promise<void> {
    const response = await postMessage(this.#fetch, `${this.#baseUrl}/api/v1/send`, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: toMailpit(message.from),
        To: message.to.map(toMailpit),
        ReplyTo: message.replyTo && [toMailpit(message.replyTo)],
        Subject: message.subject,
        HTML: message.html,
        Text: message.text ?? '',
        Attachments: encodedAttachments(message)?.map((attachment) => ({
          Filename: attachment.filename,
          ContentType: attachment.contentType,
          ContentID: attachment.contentId,
          Content: attachment.content,
        })),
      }),
    })

    if (!response.ok) throw new MailError({ cause: 'rejected', status: response.status })
  }

  sendToEach<TRecipient extends Recipient>(
    message: MessageToEach,
    recipients: readonly TRecipient[],
  ) {
    return sendToEachLimited((copy) => this.send(copy), message, recipients, 10)
  }
}

function toMailpit(address: EmailAddress) {
  return { Email: address.email, Name: address.name ?? '' }
}
