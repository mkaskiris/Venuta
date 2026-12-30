/**
 * Every reason an expected business failure can have. A new code also needs
 * its entry in the catalog in apps/web/src/lib/business-errors.ts. See
 * docs/adr/0002-expected-failures-are-returned-values.md.
 */
export type BusinessErrorCode =
  | 'PASSWORD_ALREADY_SET'
  | 'SIGN_IN_TOO_OLD'
  /** The Event changed since the write's copy (docs/adr/0005), or isn't in the move's start status. */
  | 'EVENT_CONFLICT'
  /** The Event can't go back to Draft while Persons are registered for it. */
  | 'EVENT_HAS_REGISTRATIONS'
  /** The Event has started, so it can't be cancelled. */
  | 'EVENT_STARTED'
  /** A ticket for the Event is checked in, so it can't be moved online. */
  | 'EVENT_HAS_CHECK_INS'
  /** The Event was cancelled, which is final, so it can't be edited. */
  | 'EVENT_CANCELLED'
  /** The Event has ended, so it can't be edited. */
  | 'EVENT_ENDED'
  /** The Event isn't Published or has ended, so its Registrations can't change. */
  | 'REGISTRATION_CLOSED'
  | 'DETAILS_CLOSED'
  /** The Ticket Type has fewer places than requested. */
  | 'SOLD_OUT'
  /** The start of sales of a Ticket Type in the Order is still ahead. */
  | 'TICKET_SALES_NOT_STARTED'
  /** Sales of a Ticket Type in the Order have ended. */
  | 'TICKET_SALES_ENDED'
  /** The Person's Registration for the Event is already active. */
  | 'ALREADY_REGISTERED'
  | 'ATTENDEE_REQUIRED'
  /** A ticket lacks an answer to a required question. */
  | 'ANSWER_REQUIRED'
  /** An answer doesn't fit any question the Event asks now, so the form it came from is outdated. */
  | 'ANSWERS_OUTDATED'
  /** The ticket has been checked in, so it can't be changed or cancelled. */
  | 'TICKET_CHECKED_IN'
  /** The Event isn't Published, in person and still running, so it admits nobody. */
  | 'CHECK_IN_CLOSED'
  | 'TICKET_NOT_FOR_TODAY'
  /** No ticket of the Event has the scanned code now: not a code, another Event's, or replaced. */
  | 'TICKET_CODE_UNKNOWN'
  /** Only an active ticket nobody has claimed can have its Attendee changed. */
  | 'TICKET_NOT_EDITABLE'
  /** The ticket changed since the write's copy (docs/adr/0005). */
  | 'REGISTRATION_CONFLICT'
  /** The ticket's Attendee email has been changed as often as it may be. */
  | 'ATTENDEE_EMAIL_LIMIT'
  /** The address a ticket names was sent as many guest ticket emails as it may get in an hour. */
  | 'GUEST_EMAIL_LIMIT'
  /** The buyer didn't accept the Org's current terms URL before paying. */
  | 'TERMS_NOT_ACCEPTED'
  /** The Registration was cancelled already. */
  | 'REGISTRATION_NOT_ACTIVE'
  /** The Registration is paid, so only the organizers cancel it. */
  | 'REGISTRATION_PAID'
  /** No payment provider is set up in this environment (no Stripe key). */
  | 'PAYMENTS_NOT_CONFIGURED'
  /** Stripe has no such account for Venuta, e.g. it was closed. */
  | 'PAYMENT_ACCOUNT_UNREACHABLE'
  /** A new Stripe account needs the country the Org is based in. */
  | 'PAYMENT_COUNTRY_REQUIRED'
  /** The Org's Stripe account is connected, so it can't be replaced; disconnect it first. */
  | 'PAYMENT_ACCOUNT_CONNECTED'
  /** The Org's Stripe account can't take payments, so a Ticket Type can't be priced above 0. */
  | 'PAYMENTS_NOT_ENABLED'
  /** A Published Event that hasn't ended sells paid Ticket Types, so Stripe can't be disconnected. */
  | 'PAID_TICKETS_ON_SALE'
  /** The Org's Stripe account is disconnected or can't take payments, so a paid Ticket Type can't be bought. */
  | 'ORGANIZER_CANNOT_TAKE_PAYMENTS'
  /** The Ticket Type changed since the write's copy (docs/adr/0005). */
  | 'TICKET_TYPE_CONFLICT'
  /** The Ticket Type has Registrations, so it can't be deleted. */
  | 'TICKET_TYPE_HAS_REGISTRATIONS'
  /** Promo codes are limited to the Ticket Type, so it can't be deleted. */
  | 'TICKET_TYPE_HAS_PROMO_CODES'
  /** The Ticket Type has Registrations, so it keeps what it admits to, except for days added. */
  | 'TICKET_TYPE_ADMISSION_FIXED'
  /** The Ticket Type's capacity can't drop below its active Registrations. */
  | 'CAPACITY_BELOW_REGISTERED'
  /** An Event keeps at least one Ticket Type. */
  | 'LAST_TICKET_TYPE'
  /** The Performer changed since the write's copy (docs/adr/0005). */
  | 'PERFORMER_CONFLICT'
  /** A Performer was added to or removed from the Event since its list was read. */
  | 'PERFORMERS_CHANGED'
  /** The same human is on the Event already. */
  | 'PERFORMER_ALREADY_ADDED'
  /** The Session changed since the write's copy (docs/adr/0005). */
  | 'SESSION_CONFLICT'
  /** More tickets chose the Session than the limit it was given. */
  | 'SESSION_LIMIT_BELOW_CHOSEN'
  /** Every place in the Session is taken. */
  | 'SESSION_FULL'
  /** The Session has started, so its places are neither taken nor given up. */
  | 'SESSION_STARTED'
  /** The ticket doesn't cover the Session, or people no longer choose it, or it was deleted. */
  | 'SESSION_NOT_OFFERED'
  /** The Session's day or time changed since the Buyer chose it. */
  | 'SESSION_MOVED'
  /** The ticket is for a number of Sessions, and this isn't that many different ones. */
  | 'SESSION_COUNT_WRONG'
  /** The ticket was checked in at the Session, so it can't give it up. */
  | 'SESSION_CHECKED_IN'
  /** The Session has a limit and the ticket has no place in it, so its door refuses it. */
  | 'NO_PLACE_IN_SESSION'
  /** The ticket doesn't cover the Session and has no place in it, so its door refuses it. */
  | 'TICKET_NOT_FOR_SESSION'
  /** People don't choose the Session any more, or it isn't the Event's, so nobody is checked in at it. */
  | 'SESSION_WITHOUT_CHECK_IN'
  /** The Event's agenda is hidden, so nobody chooses its Sessions. */
  | 'AGENDA_HIDDEN'
  /** A Session names a Performer who was removed from its Event, or was never on it. */
  | 'PERFORMER_NOT_ON_EVENT'
  /** The question changed since the write's copy (docs/adr/0005). */
  | 'QUESTION_CONFLICT'
  /** A ticket answered the question, so its type can't change. */
  | 'QUESTION_ANSWERED'
  /** A ticket's answer picked the choice, so it can't be removed. */
  | 'QUESTION_CHOICE_PICKED'
  /** A question was added to or removed from the Event since its list was read. */
  | 'QUESTIONS_CHANGED'
  /** The Event has this ready-made question already. */
  | 'QUESTION_ALREADY_ADDED'
  /** The Event has as many questions as it may. */
  | 'QUESTION_LIMIT'
  /** The Event has a promo code with the same text already. */
  | 'PROMO_CODE_TAKEN'
  /** The promo code changed since the write's copy (docs/adr/0005). */
  | 'PROMO_CODE_CONFLICT'
  /** A Registration carries the promo code, so its text can't change. */
  | 'PROMO_CODE_TEXT_FIXED'
  /** A Registration carries the promo code, so it can't be deleted. */
  | 'PROMO_CODE_HAS_REGISTRATIONS'
  /** The promo code's ticket limit can't drop below its pending and active Registrations. */
  | 'PROMO_CODE_LIMIT_BELOW_USED'
  /** The promo code is off or isn't the Event's: alike, so nobody learns which codes exist. */
  | 'PROMO_CODE_INVALID'
  | 'PROMO_CODE_ENDED'
  | 'PROMO_CODE_NOT_STARTED'
  /** The promo code has fewer places left than the Order needs. */
  | 'PROMO_CODE_USED_UP'
  /** A promo code names a Ticket Type that was deleted from its Event, or was never on it. */
  | 'TICKET_TYPE_NOT_ON_EVENT'
  /** The Event has Orders in its currency, so the currency can't change. */
  | 'CURRENCY_LOCKED'
  | 'IMAGE_TOO_LARGE'
  /** The file isn't a JPEG, PNG or WebP. */
  | 'IMAGE_UNSUPPORTED'
  /** The image would take too much memory to decode. */
  | 'IMAGE_TOO_MANY_PIXELS'

/**
 * What a repository or service returns when it can fail in an expected way:
 * the value, or the reason it failed. Only bugs are thrown.
 */
export type Result<T, R extends BusinessErrorCode = never> =
  | { ok: true; value: T }
  | { ok: false; reason: R }

/** A success carrying `value`. */
export function ok<T>(value: T): Result<T> {
  return { ok: true, value }
}

/** An expected failure for `reason`. */
export function fail<R extends BusinessErrorCode>(reason: R): Result<never, R> {
  return { ok: false, reason }
}
