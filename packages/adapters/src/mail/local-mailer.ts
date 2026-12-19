import {
  type EmailAddress,
  type EmailMessage,
  type Mailer,
  type MessageToEach,
  type Recipient,
  sendToEachLimited,
} from '@venuta/core'
import { base64 } from './base64.ts'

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
    const response = await this.#fetch(`${this.#baseUrl}/api/v1/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: toMailpit(message.from),
        To: message.to.map(toMailpit),
        Subject: message.subject,
        HTML: message.html,
        Text: message.text ?? '',
        Attachments: attachmentsOf(message),
      }),
    })

    if (!response.ok) {
      throw new Error(`Mailpit rejected message: ${response.status} ${await response.text()}`)
    }
  }

  sendToEach<TRecipient extends Recipient>(
    message: MessageToEach,
    recipients: readonly TRecipient[],
  ) {
    return sendToEachLimited((copy) => this.send(copy), message, recipients, 10)
  }
}

/** Files and inline images, as Mailpit's `Attachments`; one with a `ContentID` is inline. */
function attachmentsOf({ attachments = [], inlineImages = [] }: EmailMessage) {
  if (!attachments.length && !inlineImages.length) return undefined
  return [
    ...attachments.map((attachment) => ({
      Filename: attachment.filename,
      ContentType: attachment.contentType,
      Content: base64(attachment.content),
    })),
    ...inlineImages.map((image) => ({
      Filename: `${image.contentId}.png`,
      ContentType: 'image/png',
      ContentID: image.contentId,
      Content: base64(image.content),
    })),
  ]
}

function toMailpit(address: EmailAddress) {
  return { Email: address.email, Name: address.name ?? '' }
}
