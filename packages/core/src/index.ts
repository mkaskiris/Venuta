// Domain logic and the interfaces ("ports") it depends on.
// Rule: nothing in this package imports a framework, runtime or vendor SDK.
// Implementations of these interfaces live in @venuta/adapters.

export type { EmailAddress, EmailMessage, Mailer } from './mail/mailer.ts'
