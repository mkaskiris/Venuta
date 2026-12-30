import type { BusinessErrorCode } from '@venuta/db'
import { m } from '#/paraglide/messages'

/** The statuses a business error may have: client errors only, never a 5xx. */
export type ClientErrorStatus = 400 | 403 | 404 | 409 | 410 | 422 | 429

/** Each code's status and the client-safe message the person sees. */
export type BusinessErrorCatalog<C extends string> = Record<
  C,
  { status: ClientErrorStatus; message: string }
>

/**
 * One entry per `BusinessErrorCode`: a missing, extra or misspelt entry, or a
 * non-client status, fails to compile. See
 * docs/adr/0002-expected-failures-are-returned-values.md.
 */
export const businessErrors = {
  PASSWORD_ALREADY_SET: { status: 409, message: m.auth_password_already_set() },
  SIGN_IN_TOO_OLD: { status: 403, message: m.auth_sign_in_too_old() },
  IMAGE_TOO_LARGE: { status: 422, message: m.image_too_large() },
  IMAGE_UNSUPPORTED: { status: 422, message: m.image_unsupported() },
  IMAGE_TOO_MANY_PIXELS: { status: 422, message: m.image_too_many_pixels() },
  EVENT_CONFLICT: { status: 409, message: m.events_conflict() },
  EVENT_HAS_REGISTRATIONS: { status: 409, message: m.events_has_registrations() },
  EVENT_STARTED: { status: 409, message: m.events_started_error() },
  EVENT_HAS_CHECK_INS: { status: 409, message: m.events_has_check_ins_error() },
  EVENT_CANCELLED: { status: 409, message: m.events_cancelled_error() },
  EVENT_ENDED: { status: 409, message: m.events_ended_error() },
  REGISTRATION_CLOSED: { status: 409, message: m.registration_closed_error() },
  DETAILS_CLOSED: { status: 409, message: m.registration_details_closed_error() },
  SOLD_OUT: { status: 409, message: m.registration_sold_out_error() },
  TICKET_SALES_NOT_STARTED: {
    status: 409,
    message: m.registration_sales_not_started_error(),
  },
  TICKET_SALES_ENDED: { status: 409, message: m.registration_sales_ended_error() },
  ATTENDEE_REQUIRED: { status: 422, message: m.registration_attendee_required() },
  ANSWER_REQUIRED: { status: 422, message: m.registration_answer_required() },
  ANSWERS_OUTDATED: { status: 409, message: m.registration_answers_outdated() },
  ALREADY_REGISTERED: { status: 409, message: m.registration_already() },
  TICKET_CHECKED_IN: { status: 409, message: m.registration_ticket_checked_in_error() },
  CHECK_IN_CLOSED: { status: 409, message: m.attendees_check_in_closed_error() },
  TICKET_NOT_FOR_TODAY: { status: 409, message: m.attendees_not_for_today_error() },
  TICKET_CODE_UNKNOWN: { status: 404, message: m.scan_code_unknown_error() },
  TICKET_NOT_EDITABLE: { status: 409, message: m.registration_ticket_not_editable() },
  REGISTRATION_CONFLICT: { status: 409, message: m.registration_conflict() },
  ATTENDEE_EMAIL_LIMIT: { status: 409, message: m.registration_attendee_email_limit() },
  GUEST_EMAIL_LIMIT: { status: 429, message: m.registration_guest_email_limit() },
  TERMS_NOT_ACCEPTED: { status: 409, message: m.registration_terms_not_accepted_error() },
  REGISTRATION_NOT_ACTIVE: { status: 409, message: m.registration_not_active_error() },
  REGISTRATION_PAID: { status: 409, message: m.registration_paid_error() },
  PAYMENTS_NOT_CONFIGURED: { status: 409, message: m.payments_not_configured() },
  PAYMENT_ACCOUNT_UNREACHABLE: { status: 409, message: m.payments_account_unreachable() },
  PAYMENT_COUNTRY_REQUIRED: { status: 422, message: m.payments_country_required() },
  PAYMENT_ACCOUNT_CONNECTED: { status: 409, message: m.payments_account_connected() },
  PAYMENTS_NOT_ENABLED: { status: 409, message: m.payments_not_enabled() },
  PAID_TICKETS_ON_SALE: { status: 409, message: m.payments_paid_tickets_on_sale() },
  ORGANIZER_CANNOT_TAKE_PAYMENTS: {
    status: 409,
    message: m.payments_organizer_cannot_take_payments(),
  },
  TICKET_TYPE_CONFLICT: { status: 409, message: m.ticket_types_conflict() },
  TICKET_TYPE_HAS_REGISTRATIONS: { status: 409, message: m.ticket_types_has_registrations() },
  TICKET_TYPE_HAS_PROMO_CODES: { status: 409, message: m.ticket_types_has_promo_codes_error() },
  TICKET_TYPE_ADMISSION_FIXED: { status: 409, message: m.ticket_types_admission_fixed() },
  CAPACITY_BELOW_REGISTERED: { status: 409, message: m.ticket_types_capacity_below_registered() },
  LAST_TICKET_TYPE: { status: 409, message: m.ticket_types_last() },
  PERFORMER_CONFLICT: { status: 409, message: m.performers_conflict() },
  PERFORMERS_CHANGED: { status: 409, message: m.performers_changed() },
  PERFORMER_ALREADY_ADDED: { status: 409, message: m.performers_already_added() },
  SESSION_CONFLICT: { status: 409, message: m.agenda_conflict() },
  SESSION_LIMIT_BELOW_CHOSEN: { status: 409, message: m.agenda_limit_below_chosen_error() },
  SESSION_FULL: { status: 409, message: m.sessions_full_error() },
  SESSION_STARTED: { status: 409, message: m.sessions_started_error() },
  SESSION_NOT_OFFERED: { status: 409, message: m.sessions_not_offered() },
  SESSION_MOVED: { status: 409, message: m.sessions_moved_error() },
  SESSION_COUNT_WRONG: { status: 409, message: m.sessions_count_wrong_error() },
  SESSION_CHECKED_IN: { status: 409, message: m.sessions_checked_in_error() },
  NO_PLACE_IN_SESSION: { status: 409, message: m.scan_no_place_error() },
  TICKET_NOT_FOR_SESSION: { status: 409, message: m.scan_not_for_session_error() },
  SESSION_WITHOUT_CHECK_IN: { status: 409, message: m.scan_session_without_check_in_error() },
  AGENDA_HIDDEN: { status: 409, message: m.sessions_agenda_hidden() },
  PERFORMER_NOT_ON_EVENT: { status: 409, message: m.agenda_performer_not_on_event() },
  QUESTION_CONFLICT: { status: 409, message: m.questions_conflict() },
  QUESTION_ANSWERED: { status: 409, message: m.questions_type_fixed() },
  QUESTION_CHOICE_PICKED: { status: 409, message: m.questions_choice_picked_error() },
  QUESTIONS_CHANGED: { status: 409, message: m.questions_changed() },
  QUESTION_ALREADY_ADDED: { status: 409, message: m.questions_already_added() },
  QUESTION_LIMIT: { status: 409, message: m.questions_limit() },
  PROMO_CODE_TAKEN: { status: 409, message: m.promo_codes_taken() },
  PROMO_CODE_CONFLICT: { status: 409, message: m.promo_codes_conflict() },
  PROMO_CODE_TEXT_FIXED: { status: 409, message: m.promo_codes_text_fixed_error() },
  PROMO_CODE_HAS_REGISTRATIONS: { status: 409, message: m.promo_codes_has_registrations() },
  PROMO_CODE_LIMIT_BELOW_USED: { status: 409, message: m.promo_codes_limit_below_used_error() },
  PROMO_CODE_INVALID: { status: 409, message: m.registration_promo_code_invalid() },
  PROMO_CODE_ENDED: { status: 409, message: m.registration_promo_code_ended_error() },
  PROMO_CODE_NOT_STARTED: { status: 409, message: m.registration_promo_code_not_started_error() },
  PROMO_CODE_USED_UP: { status: 409, message: m.registration_promo_code_used_up_error() },
  TICKET_TYPE_NOT_ON_EVENT: { status: 409, message: m.promo_codes_ticket_type_gone() },
  CURRENCY_LOCKED: { status: 409, message: m.events_currency_locked() },
} satisfies BusinessErrorCatalog<BusinessErrorCode>

/** Builds `errorsFor` over `catalog`. The app uses `errorsFor`; tests pass their own catalog. */
export function errorsFrom<C extends BusinessErrorCatalog<string>>(
  catalog: C,
): <K extends keyof C & string>(...codes: K[]) => Pick<C, K> {
  return <K extends keyof C & string>(...codes: K[]): Pick<C, K> =>
    // Object.fromEntries loses the keys' types; `codes` are exactly K.
    Object.fromEntries(codes.map((code) => [code, catalog[code]])) as Pick<C, K>
}

/**
 * The catalog entries a procedure can fail with, for oRPC's `.errors()`:
 * `.errors(errorsFor('ALREADY_MEMBER'))`.
 */
export const errorsFor = errorsFrom(businessErrors)

/**
 * The value of an ok result; for a failure, throws the procedure's declared
 * error for its reason. `errors` is the handler's `errors`, and must cover
 * every reason the result's type can carry, so a procedure that misses one
 * fails to compile.
 */
export function orThrow<T, R extends string>(
  result: { ok: true; value: T } | { ok: false; reason: R },
  errors: NoInfer<Record<R, () => Error>>,
): T {
  if (result.ok) return result.value
  throw errors[result.reason]()
}
