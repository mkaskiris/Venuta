import {
  type EmailAddress,
  type EmailMessage,
  type Mailer,
  type MessageToEach,
  type Recipient,
  sendToEachLimited,
} from '@venuta/core'
import { base64 } from './base64.ts'

export interface ResendMailerOptions {
  apiKey: string
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch
}

/** Production adapter: sends through Resend's HTTP API, one message per request. */
export class ResendMailer implements Mailer {
  readonly #apiKey: string
  readonly #fetch: typeof fetch

  constructor(options: ResendMailerOptions) {
    this.#apiKey = options.apiKey
    // Wrapped so the global fetch isn't called with `this` = ResendMailer
    // (Workers throw "Illegal invocation").
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init))
  }

  async send(message: EmailMessage): Promise<void> {
    const response = await this.#fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.#apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: toResend(message.from),
        to: message.to.map(toResend),
        subject: message.subject,
        html: message.html,
        text: message.text,
        attachments: attachmentsOf(message),
      }),
    })

    if (!response.ok) {
      throw new Error(`Resend rejected message: ${response.status} ${await response.text()}`)
    }
  }

  // Resend's batch endpoint takes no attachments, so each copy is its own send.
  sendToEach<TRecipient extends Recipient>(
    message: MessageToEach,
    recipients: readonly TRecipient[],
  ) {
    return sendToEachLimited((copy) => this.send(copy), message, recipients, 2)
  }
}

/** Files and inline images; one with a `content_id` is inline. */
function attachmentsOf({ attachments = [], inlineImages = [] }: EmailMessage) {
  if (!attachments.length && !inlineImages.length) return undefined
  return [
    ...attachments.map((attachment) => ({
      filename: attachment.filename,
      content_type: attachment.contentType,
      content: base64(attachment.content),
    })),
    ...inlineImages.map((image) => ({
      filename: `${image.contentId}.png`,
      content_type: 'image/png',
      content_id: image.contentId,
      content: base64(image.content),
    })),
  ]
}

/** `"Name" <email>`, quoted so a comma or angle bracket in the name can't split the address. */
function toResend({ email, name }: EmailAddress) {
  return name ? `"${name.replace(/["\\]/g, '\\$&')}" <${email}>` : email
}
