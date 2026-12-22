/** Why the mail provider didn't take a message: it refused, or never answered. */
export type MailFailure = { cause: 'rejected'; status: number } | { cause: 'unreachable' }

/**
 * What a `Mailer` adapter throws when a message isn't sent. Safe to log: it never holds the
 * provider's response or the network error, which can repeat addresses and email contents.
 */
export class MailError extends Error {
  override readonly name = 'MailError'
  readonly failure: MailFailure

  constructor(failure: MailFailure) {
    super(
      failure.cause === 'rejected'
        ? `The mail provider rejected the message: ${failure.status}`
        : 'The mail provider could not be reached',
    )
    this.failure = failure
  }
}

/**
 * What may be logged about an email that wasn't sent. Any error but a `MailError` is only
 * named, as its message can hold personal data (a failed query lists its parameters).
 */
export type LoggableFailure = MailFailure | { error: string }

export function loggableFailure(error: unknown): LoggableFailure {
  if (error instanceof MailError) return error.failure
  return { error: error instanceof Error ? error.name : typeof error }
}
