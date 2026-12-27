import type { LoggableFailure } from './mail-error.ts'

export interface EmailAddress {
  email: string
  name?: string
}

/** One of many recipients of a message; `id` names them in logs instead of their address. */
export interface Recipient extends EmailAddress {
  id?: string
}

export interface FailedRecipient<TRecipient extends Recipient = Recipient> {
  recipient: TRecipient
  failure: LoggableFailure
}

export interface EmailMessage {
  from: EmailAddress
  to: EmailAddress[]
  /** Where replies go; without it, to `from`. */
  replyTo?: EmailAddress
  subject: string
  /** Rendered HTML body (templates are rendered with React Email before sending). */
  html: string
  /** Plain-text fallback. */
  text?: string
  attachments?: EmailAttachment[]
  /** PNGs embedded in the message, which `html` shows as `<img src="cid:{contentId}">`. */
  inlineImages?: InlinePng[]
}

export interface EmailAttachment {
  filename: string
  /** MIME type, e.g. text/calendar. */
  contentType: string
  /** The file's text, or its bytes. */
  content: string | Uint8Array
}

export interface InlinePng {
  /** Names the image in `html`'s `cid:` URLs; distinct within a message. */
  contentId: string
  /** The PNG file's bytes. */
  content: Uint8Array
}

/**
 * Sends transactional email. All application code sends email through this
 * interface; the provider (Mailpit locally, Resend in production) is an adapter.
 */
export interface Mailer {
  /** Throws a `MailError` when the provider doesn't take the message. */
  send(message: EmailMessage): Promise<void>
  /**
   * Sends each recipient their own copy of `message`, batched and throttled as
   * the provider allows. Never rejects for a recipient; `failed` lists those it
   * couldn't send to, and why.
   */
  sendToEach<TRecipient extends Recipient>(
    message: MessageToEach,
    recipients: readonly TRecipient[],
  ): Promise<{ failed: FailedRecipient<TRecipient>[] }>
}

/** A message for `Mailer.sendToEach`, which addresses each copy; inline images go only through `send`. */
export type MessageToEach = Omit<EmailMessage, 'to' | 'inlineImages'> & {
  // `never`, not just omitted: a prebuilt message's extra properties pass `Omit` and reach every copy.
  inlineImages?: never
}
