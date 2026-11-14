export interface EmailAddress {
  email: string
  name?: string
}

export interface EmailMessage {
  from: EmailAddress
  to: EmailAddress[]
  subject: string
  /** Rendered HTML body (templates are rendered with React Email before sending). */
  html: string
  /** Plain-text fallback. */
  text?: string
}

/**
 * Sends transactional email. All application code sends email through this
 * interface; the provider (Mailpit locally, Resend in production) is an adapter.
 */
export interface Mailer {
  send(message: EmailMessage): Promise<void>
}
