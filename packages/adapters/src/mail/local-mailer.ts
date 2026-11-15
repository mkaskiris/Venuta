import type { EmailAddress, EmailMessage, Mailer } from '@venuta/core'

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
      }),
    })

    if (!response.ok) {
      throw new Error(`Mailpit rejected message: ${response.status} ${await response.text()}`)
    }
  }
}

function toMailpit(address: EmailAddress) {
  return { Email: address.email, Name: address.name ?? '' }
}
