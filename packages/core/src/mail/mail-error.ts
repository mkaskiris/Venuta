export type MailFailure =
  | { cause: 'rejected'; status: number }
  | { cause: 'unreachable' }
  | { cause: 'unconfigured' }

/** Safe to log: it leaves out the provider's response and the network error, which can repeat addresses and email contents. */
export class MailError extends Error {
  override readonly name = 'MailError'
  readonly failure: MailFailure

  constructor(failure: MailFailure) {
    super(messageOf(failure))
    this.failure = failure
  }
}

function messageOf(failure: MailFailure) {
  switch (failure.cause) {
    case 'rejected':
      return `The mail provider rejected the message: ${failure.status}`
    case 'unreachable':
      return 'The mail provider could not be reached'
    case 'unconfigured':
      return 'No Mailer configured: set MAILPIT_URL (ResendMailer is not wired up yet)'
  }
}

/** Any error but a `MailError` is only named: its message can hold personal data, as a failed query's parameters do. */
export type LoggableFailure = MailFailure | { error: string }

export function loggableFailure(error: unknown): LoggableFailure {
  if (error instanceof MailError) return error.failure
  return { error: error instanceof Error ? error.name : typeof error }
}
