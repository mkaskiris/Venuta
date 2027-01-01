// The browser-safe part of core: schemas, limits and pure functions, with no
// path to @venuta/db at runtime (depcruise `rules-stay-off-the-server`).
// Browser code imports only this entry; the root `@venuta/core` is server-only.

export { type Admission, maxSessionsOfTicket } from './event/admission.ts'
export { dayOfDate, lastDayOf, sessionDate } from './event/agenda.ts'
export { byAgendaOrder, endsNextDay } from './event/agenda-order.ts'
export {
  answerLimits,
  clearedAnswers,
  missingAnswers,
  type TicketAnswer,
  ticketAnswers,
} from './event/answer-input.ts'
export { type AttendanceFilter, admitsCheckIns, attendanceFilters } from './event/check-in.ts'
export {
  amountText,
  type Currency,
  currencies,
  currency,
  defaultCurrencyOf,
  formatMoney,
  parseMoney,
  parsePercentage,
  percentageText,
} from './event/currency.ts'
export {
  detailsCloseDays,
  detailsDayPassed,
  detailsLastDay,
} from './event/details-close.ts'
export { type EventImageSlot, eventImageSlots } from './event/event-image-slot.ts'
export { eventInput, eventLimits, type ValidEventInput } from './event/event-input.ts'
export {
  type EventStatus,
  type StatusTarget,
  statusTargets,
} from './event/event-status.ts'
export {
  maxTicketsPerOrder,
  type OrderTickets,
  orderTickets,
  orderTimes,
  type SeenSession,
  type TicketAttendee,
  ticketAttendee,
} from './event/order-input.ts'
export {
  asksForSessions,
  choicesInOrder,
  hasSessionsToChoose,
  type OfferedSession,
  rivalsOf,
  startingPicks,
} from './event/order-sessions.ts'
export {
  type PerformerInput,
  type PerformerKind,
  performerInput,
  performerKinds,
  performerLimits,
} from './event/performer-input.ts'
export {
  type PromoCodeInput,
  promoCodeEdit,
  promoCodeInput,
  promoCodeLimits,
  promoCodeText,
} from './event/promo-code-input.ts'
export { type Discount, discountedPrice, type PromoCodeState } from './event/promo-code-rules.ts'
export {
  type QuestionEdit,
  type QuestionInput,
  type QuestionPreset,
  questionEdit,
  questionInput,
  questionLimits,
  questionPresets,
} from './event/question-input.ts'
export {
  canList,
  coversFewer,
  doorOrder,
  isSameTime,
  overlaps,
  type SessionChoice,
  type SessionNumber,
  sessionNumber,
  tellsHolders,
} from './event/session-choice.ts'
export { type SessionInput, sessionInput, sessionLimits } from './event/session-input.ts'
export { eventSlug, shortCodeOf } from './event/short-code.ts'
export {
  type DatedTicket,
  datedAdmission,
  daysOfEvent,
  nextDate,
  ownDates,
  ticketDates,
} from './event/ticket-days.ts'
export { nextTicketLook, type TicketLook, ticketLooks } from './event/ticket-look.ts'
export type { TicketSales } from './event/ticket-sales.ts'
export {
  newEventTicketType,
  type TicketTypeInput,
  ticketTypeInput,
  ticketTypeLimits,
} from './event/ticket-type-input.ts'
export {
  type ProfileInput,
  profileInput,
  profileLimits,
  startingProfile,
} from './identity/profile-input.ts'
export {
  checkImage,
  type ImageRefusal,
  imageLimits,
  imageTypes,
} from './images/image-check.ts'
export {
  orgContactLimits,
  orgSupportEmail,
  orgTermsUrl,
} from './organization/org-contact.ts'
export { orgName, orgNameLimits } from './organization/org-name.ts'
export { orgSlug, orgSlugLimits, orgSlugPattern } from './organization/org-slug.ts'
export { type PageInput, pageByDate, pageByName, searchInput, searchLimits } from './page.ts'
export {
  type PaymentCountry,
  paymentCountries,
  paymentCountry,
} from './payments/payment-country.ts'
