export interface EmailAddress {
  email: string
  name?: string
}

/** One of many recipients of a message; `id` names them in logs instead of their address. */
export interface Recipient extends EmailAddress {
  id?: string
}

export interface EmailMessage {
  from: EmailAddress
  to: EmailAddress[]
  subject: string
  /** Rendered HTML body (templates are rendered with React Email before sending). */
  html: string
  /** Plain-text fallback. */
  text?: string
  attachments?: EmailAttachment[]
}

export interface EmailAttachment {
  filename: string
  /** MIME type, e.g. text/calendar. */
  contentType: string
  /** The file's text. */
  content: string
}

/**
 * Sends transactional email. All application code sends email through this
 * interface; the provider (Mailpit locally, Resend in production) is an adapter.
 */
export interface Mailer {
  send(message: EmailMessage): Promise<void>
  /**
   * Sends each recipient their own copy of `message`, batched and throttled as
   * the provider allows. Never rejects for a recipient; `failed` lists those it
   * couldn't send to, as passed.
   */
  sendToEach<TRecipient extends Recipient>(
    message: MessageToEach,
    recipients: readonly TRecipient[],
  ): Promise<{ failed: TRecipient[] }>
}

/** A message for `Mailer.sendToEach`, which addresses each copy. */
export type MessageToEach = Omit<EmailMessage, 'to'>
