// Services: business rules and Zod schemas, one folder per module, on top of
// the module's @venuta/db repositories (docs/adr/0001-layering.md), plus the
// interfaces ("ports") they depend on, such as Mailer. Server-only: browser code
// imports `@venuta/core/rules`, which this entry also re-exports.
// Implementations of the interfaces live in @venuta/adapters.

export * from './event/index.ts'
export * from './identity/index.ts'
export type { ImageStore } from './images/image-store.ts'
export { type ImageUrl, imageUrls } from './images/image-url.ts'
export {
  type LoggableFailure,
  loggableFailure,
  MailError,
  type MailFailure,
} from './mail/mail-error.ts'
export type {
  EmailAddress,
  EmailAttachment,
  EmailMessage,
  FailedRecipient,
  InlinePng,
  Mailer,
  MessageToEach,
  Recipient,
} from './mail/mailer.ts'
export { sendToEachLimited } from './mail/send-to-each.ts'
export * from './organization/index.ts'
export {
  type Checkout,
  type CheckoutCompleted,
  type CheckoutExpired,
  type CheckoutRequest,
  notConfiguredPayments,
  type PaymentAccount,
  type PaymentAccountState,
  type Payments,
  type PaymentsFailure,
  type Refund,
  type RefundChanged,
} from './payments/payments.ts'
export * from './rules.ts'
