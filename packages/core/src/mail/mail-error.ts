export type MailFailure = { cause: 'rejected'; status: number } | { cause: 'unreachable' }

/** Safe to log: it leaves out the provider's response and the network error, which can repeat addresses and email contents. */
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

/** Any error but a `MailError` is only named: its message can hold personal data, as a failed query's parameters do. */
export type LoggableFailure = MailFailure | { error: string }

export function loggableFailure(error: unknown): LoggableFailure {
  if (error instanceof MailError) return error.failure
  return { error: error instanceof Error ? error.name : typeof error }
}
