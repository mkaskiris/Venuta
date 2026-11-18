// Services: business rules and Zod schemas, one folder per module, on top of
// the module's @venuta/db repositories (docs/adr/0001-layering.md), plus the
// interfaces ("ports") they depend on, such as Mailer.
// Rule: nothing in this package imports drizzle-orm, a framework, runtime or vendor SDK.
// Implementations of the interfaces live in @venuta/adapters.

export * from './event/index.ts'
export * from './identity/index.ts'
export * from './image-url.ts'
export type { EmailAddress, EmailMessage, Mailer } from './mail/mailer.ts'
export * from './organization/index.ts'
export { type PageInput, pageInput } from './page.ts'
