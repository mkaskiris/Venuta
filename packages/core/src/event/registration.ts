import { type BusinessErrorCode, type Db, fail, ok, type Result } from '@venuta/db'
import * as answers from '@venuta/db/event/answer.repository'
import * as checkouts from '@venuta/db/event/checkout.repository'
import * as events from '@venuta/db/event/event.repository'
import * as questions from '@venuta/db/event/question.repository'
import * as registrations from '@venuta/db/event/registration.repository'
import * as sessionPlaces from '@venuta/db/event/session-place.repository'
import { listOfPublished } from '@venuta/db/event/ticket-type.repository'
import { z } from 'zod'
import { findPersonsAsShown } from '../identity/index.ts'
import { connectedPaymentAccountId, findOrg, type Org, orgNamesOf } from '../organization/index.ts'
import type { PageInput } from '../page.ts'
import type { Payments } from '../payments/payments.ts'
import type { Admission } from './admission.ts'
import { sessionDate } from './agenda.ts'
import { byAgendaOrder } from './agenda-order.ts'
import {
  type AnswerEditIssue,
  type AnswerIssue,
  answerEditIssue,
  answerIssue,
  answersFit,
  type TicketAnswer,
} from './answer-input.ts'
import { type AttendanceFilter, admitsCheckIns } from './check-in.ts'
import { startCheckout } from './checkout.ts'
import { detailsLastDay } from './details-close.ts'
import {
  closedToEdits,
  closedToRegistration,
  detailsClosed,
  type EventClosed,
  type findPublishedEvent,
  hasEnded,
  orgOfEvent,
  recipientOf,
  supportEmailOf,
  toEvent,
} from './event.ts'
import {
  emailsOn,
  findGuestAtLimit,
  guestEmailIssue,
  takeGuestEmails,
} from './guest-email-limit.ts'
import {
  type AttendeeIssue,
  attendeeIssue,
  type OrderTickets,
  type OrderTimes,
  type TicketAttendee,
} from './order-input.ts'
import { checksCreditNote, paidOrderOf, refundedOrderOf } from './paid-order.ts'
import { discountedPrice } from './promo-code-rules.ts'
import {
  type PromoCodeIssue,
  pageCode,
  promoCodeForOrder,
  promoCodeOfHeld,
} from './promo-code-sale.ts'
import { coversFewer, refusalAtDoor } from './session-choice.ts'
import { placesOf, type SessionIssue } from './session-places.ts'
import { eventSlug } from './short-code.ts'
import { admittedDates, coversNow, datedAdmission, keepsAdmission } from './ticket-days.ts'
import type { TicketLook } from './ticket-look.ts'
import { type SalesIssue, salesIssue } from './ticket-sales.ts'
import { listTicketsWithChoices } from './ticket-sessions.ts'
import { vatAmountCents } from './vat.ts'

/** Claims every ticket naming the Person's email. A checked-in one keeps the holder it was admitted as. */
export async function claimTickets(db: Db, personId: string, verifiedEmail: string) {
  const email = verifiedEmail.toLowerCase()
  const changes: TicketChange[] = []
  for (const key of await registrations.listUnclaimedEvents(db, email)) {
    const claimed = await events.withLockedEvent(db, key, async (tx, event) => {
      const tickets = await registrations.claim(tx, event, email, personId)
      return tickets.flatMap(({ id, status, checkInToken }) =>
        status === 'active'
          ? [
              {
                organizationId: event.organizationId,
                eventId: event.id,
                id,
                checkInToken,
                email,
                recipientId: personId,
              },
            ]
          : [],
      )
    })
    changes.push(...(claimed ?? []))
  }
  return changes
}

/**
 * Who registers; `needsInvoice` makes a paid Ticket Type's Checkout issue one. `promoCode` is the
 * one on their page: a new Order is sold with it, and leaving Checkout returns to it.
 */
type Buyer = { id: string; email: string; needsInvoice: boolean; promoCode: string | null }

/**
 * A `repeat` Order says it is one, so a first Order sent twice is refused rather than sold again.
 * Unless its tickets are named, `forMe` makes the first one of a repeat Order the Buyer's; a first
 * Order's always is.
 */
type NewOrder = { acceptedTermsUrl: string | null; repeat: boolean; forMe: boolean }

/** A free Order completes at once. A paid Order holds all its places until Checkout finishes. */
export function registerForEvent(
  db: Db,
  payments: Payments,
  shortCode: string,
  tickets: OrderTickets,
  buyer: Buyer & NewOrder & { times: OrderTimes },
  baseUrl: string,
  termsAgreement: (termsUrl: string) => string,
): Promise<Registered | undefined> {
  return register(db, payments, shortCode, tickets, buyer, baseUrl, termsAgreement)
}

/**
 * Expire the old Checkout outside the Event lock, then reserve the same tickets
 * with the terms previously accepted and the promo code they were held with. The Buyer chooses whether to invoice again.
 * Refused first when the Event is closed or a ticket isn't on sale, so an open Checkout stays payable
 * and keeps its places.
 */
export async function startCheckoutAgain(
  db: Db,
  payments: Payments,
  shortCode: string,
  buyer: Buyer,
  baseUrl: string,
  termsAgreement: (termsUrl: string) => string,
): Promise<Registered | undefined> {
  const event = await events.findPublishedByShortCode(db, shortCode)
  const now = new Date()
  if (event && closedToRegistration(event, now)) return fail('REGISTRATION_CLOSED')
  const held = await checkouts.findHeldOf(db, shortCode, buyer.id)
  if (!held) return undefined
  // All before the open Checkout is given up, so the Buyer keeps their places.
  const heldIds = held.tickets.map(({ ticketTypeId }) => ticketTypeId)
  const types = (await listOfPublished(db, shortCode)).filter(({ id }) => heldIds.includes(id))
  const notOnSale = event && salesIssue(types, event, now)
  if (notOnSale) return notOnSale
  const guests = emailsOn(held.tickets).filter((email) => email !== buyer.email.toLowerCase())
  const refused = await findGuestAtLimit(db, guests)
  if (refused) return guestEmailIssue(held.tickets, refused)
  // Without a checkout id, its creation is under way; `startCheckout` expires one it can no longer store.
  if (held.checkoutId) {
    const expired = await payments.expireCheckout(held.accountId, held.checkoutId)
    if (!expired.ok) return giveUpHeldPlaces(db, shortCode, held, buyer.id)
    if (expired.value.paid) return fail('ALREADY_REGISTERED')
  }
  return register(
    db,
    payments,
    shortCode,
    held.tickets,
    {
      ...buyer,
      times: null,
      repeat: true,
      forMe: held.forBuyer,
      acceptedTermsUrl: held.acceptedTermsUrl,
    },
    baseUrl,
    termsAgreement,
    held,
  )
}

/**
 * Frees the places of a Checkout on an account out of reach. Stripe can't say whether it was
 * paid, so its Order and payment stay pending for a late webhook to record.
 */
function giveUpHeldPlaces(
  db: Db,
  shortCode: string,
  held: { registrationId: string; orderId: string },
  personId: string,
) {
  return events.withLockedEvent(db, { publicShortCode: shortCode }, async (tx, event) => {
    const found = await registrations.findById(tx, event, held.registrationId)
    if (found?.status === 'active') return fail('ALREADY_REGISTERED')
    if (found?.status === 'pending')
      await checkouts.releaseRegistrations(tx, event, held.orderId, personId)
    return fail('ORGANIZER_CANNOT_TAKE_PAYMENTS')
  })
}

/** A registration made: a free one at once, a paid one with the Checkout to pay it on. */
type Registered =
  | Result<
      | {
          checkoutUrl: null
          buyer: { id: string; name: string; email: string }
          event: RegisteredEvent
          tickets: OrderTicket[]
        }
      | { checkoutUrl: string },
      | 'REGISTRATION_CLOSED'
      | 'EVENT_CONFLICT'
      | 'ALREADY_REGISTERED'
      | 'TERMS_NOT_ACCEPTED'
      | 'ORGANIZER_CANNOT_TAKE_PAYMENTS'
      | 'AGENDA_HIDDEN'
    >
  | PromoCodeIssue
  | SessionIssue
  | AttendeeIssue
  | AnswerIssue
  | SalesIssue
  | { ok: false; reason: 'SOLD_OUT'; ticketType: string; remaining: number }

type NewTicket = OrderTickets[number] & { registrationIds?: never }

/**
 * A held Order's tickets of one Ticket Type. `registrationIds` are those it replaces, in the order
 * of `attendees`. Without what it admits to: a Ticket Type with Registrations can't take that away.
 */
type HeldTicket = Omit<OrderTickets[number], 'admits' | 'sessions'> & {
  admits?: never
  sessions?: never
  registrationIds: string[]
  promoCodeId: string | null
}

/**
 * `registerForEvent`, first releasing the Person's held Order `releasing` under the same lock. Its
 * tickets keep their answers, unchecked: the Buyer can't answer a question added since here.
 */
async function register(
  db: Db,
  payments: Payments,
  shortCode: string,
  tickets: (NewTicket | HeldTicket)[],
  buyer: Buyer & NewOrder & { times: OrderTimes | null },
  baseUrl: string,
  termsAgreement: (termsUrl: string) => string,
  releasing?: { orderId: string; paymentId: string; checkoutId: string | null },
): Promise<Registered | undefined> {
  const shown = (await findPersonsAsShown(db, [buyer.id])).get(buyer.id)
  if (!shown) throw new Error(`Person ${buyer.id} not found`)
  const attendee = { id: buyer.id, name: shown.name, email: shown.email.toLowerCase() }
  const now = new Date()
  const key = { publicShortCode: shortCode }
  const taken = await events.withLockedEvent(db, key, async (tx, event) => {
    const { times } = buyer
    if (
      times &&
      tickets.some(({ admits }) => admits && admits.kind !== 'days') &&
      (times.startsAt.getTime() !== event.startsAt.getTime() ||
        times.endsAt.getTime() !== event.endsAt.getTime())
    )
      return fail('EVENT_CONFLICT')
    let stillHeld = false
    if (releasing) {
      // The same status Stripe's `checkout.session.expired` records, whichever comes first.
      const ended = releasing.checkoutId ? 'expired' : 'cancelled'
      stillHeld = await checkouts.release(tx, event, releasing.paymentId, ended)
    }
    const supplied = tickets.some((ticket) => ticket.attendees !== undefined)
    if (!releasing && supplied && !event.namedTickets) return fail('EVENT_CONFLICT')
    const named = releasing ? supplied : event.namedTickets
    const guestEmails = emailsOn(tickets).filter((email) => email !== attendee.email)
    const { existing, types } = await registrations.findRegisterState(
      tx,
      event,
      tickets.map((ticket) => ticket.ticketTypeId),
      buyer.id,
    )
    // Someone else's unpaid Order for a ticket they claimed isn't theirs to finish.
    if (existing.some((row) => row.status === 'pending' && row.bought))
      return fail('ALREADY_REGISTERED')
    const active = existing.filter((row) => row.status === 'active')
    if (releasing) {
      // Its payment can be recorded before this takes the lock.
      if (active.some((row) => row.orderId === releasing.orderId)) return fail('ALREADY_REGISTERED')
    } else if (buyer.repeat !== active.length > 0) {
      return fail(buyer.repeat ? 'EVENT_CONFLICT' : 'ALREADY_REGISTERED')
    }
    const issue = named ? attendeeIssue(tickets) : undefined
    if (issue) return issue
    if (closedToRegistration(event, now)) return fail('REGISTRATION_CLOSED')
    // `startCheckoutAgain` checked before it gave the old Checkout up: a refusal here would lose the places.
    const notOnSale = releasing ? undefined : salesIssue(types, event, now)
    if (notOnSale) return notOnSale
    const sessions = types.some(({ admits }) => admits.listed)
      ? await sessionPlaces.listSessions(tx, event)
      : []
    const changed = tickets.some(({ ticketTypeId, admits: seen }) => {
      const type = types.find(({ id }) => id === ticketTypeId)
      return (
        seen &&
        type &&
        (!keepsAdmission(seen, datedAdmission(type.admits, event)) ||
          coversFewer(seen, type.admits, sessions))
      )
    })
    if (changed) return fail('EVENT_CONFLICT')
    const total = tickets.reduce((sum, { quantity }) => sum + quantity, 0)
    // Ascending, which is how an Order's tickets are listed and numbered.
    const ids = Array.from({ length: total }, () => crypto.randomUUID()).sort()
    const chosen = []
    for (const {
      ticketTypeId,
      quantity,
      attendees,
      answers: given = [],
      sessions,
      registrationIds,
    } of tickets) {
      const type = types.find((type) => type.id === ticketTypeId)
      if (!type) return undefined
      if (type.capacity !== null && type.capacity - type.registeredCount < quantity) {
        return {
          ok: false,
          reason: 'SOLD_OUT',
          ticketType: type.name,
          remaining: type.capacity - type.registeredCount,
        } as const
      }
      chosen.push({
        ...type,
        registrations: ids.splice(0, quantity).map((id, index) => {
          const details = named ? attendees?.[index] : undefined
          const first = chosen.length === 0 && index === 0
          return {
            id,
            answers: given[index] ?? [],
            replaces: registrationIds?.[index],
            sessions: sessions?.[index],
            attendee: details
              ? { ...details, id: details.email === attendee.email ? buyer.id : null }
              : first && (!buyer.repeat || buyer.forMe)
                ? attendee
                : null,
          }
        }),
      })
    }
    const applied = releasing
      ? await promoCodeOfHeld(tx, event, tickets, stillHeld)
      : buyer.promoCode === null
        ? ok(null)
        : await promoCodeForOrder(tx, event, buyer.promoCode, tickets, now)
    if (!applied.ok) return applied
    const lines = chosen.map((line) => {
      const promoCode = applied.value?.covers(line.id) ? applied.value : null
      const priceCents = discountedPrice(line.priceCents, promoCode?.discount ?? null)
      return {
        ...line,
        priceCents,
        vatAmountCents: vatAmountCents(priceCents, line.vatRateBp),
        promoCodeId: promoCode?.id ?? null,
      }
    })
    const seats = lines.flatMap(({ admits, registrations }) =>
      registrations.map((seat) => ({ ...seat, admits })),
    )
    if (!releasing) {
      const issue = answerIssue(
        await answers.listAsked(tx, event),
        seats.map((seat) => seat.answers),
      )
      if (issue) return issue
    }
    const places = await placesOf(tx, event, seats, now)
    if (!places.ok) return places
    const items = lines.flatMap((line) =>
      line.priceCents === 0
        ? []
        : line.registrations.map(() => ({
            name: `${event.title}: ${line.name}`,
            priceCents: line.priceCents,
            vatRateBp: line.vatRateBp,
          })),
    )
    const orderId = crypto.randomUUID()
    let payment:
      | { paymentId: string; accountId: string; acceptedTermsUrl: string | null }
      | undefined
    if (items.length) {
      const paymentAccountId = await connectedPaymentAccountId(tx, event.organizationId)
      // A paid Ticket Type can stay on sale after a disconnect that raced its pricing (VEN-58).
      if (!paymentAccountId) return fail('ORGANIZER_CANNOT_TAKE_PAYMENTS')
      const termsUrl = (await findOrg(tx, event.organizationId))?.termsUrl ?? null
      if (termsUrl !== null && buyer.acceptedTermsUrl !== termsUrl)
        return fail('TERMS_NOT_ACCEPTED')
      payment = {
        paymentId: crypto.randomUUID(),
        accountId: paymentAccountId,
        acceptedTermsUrl: termsUrl,
      }
    }
    // A paid Order emails its guests only once it is paid, and counts them then.
    const refused = payment
      ? await findGuestAtLimit(tx, guestEmails)
      : await takeGuestEmails(
          tx,
          seats.flatMap(({ id, attendee: guest }) =>
            guest && guest.email !== attendee.email ? [{ email: guest.email, emailId: id }] : [],
          ),
        )
    if (refused) return guestEmailIssue(tickets, refused)
    await registrations.register(tx, event, lines, buyer.id, orderId, payment)
    await answers.insert(
      tx,
      event,
      seats.map((seat) => ({ registrationId: seat.id, answers: seat.answers })),
    )
    for (const { id, replaces } of seats) {
      if (replaces) await answers.move(tx, event, { from: replaces, to: id })
    }
    await sessionPlaces.insert(tx, event, places.value)
    const held = payment && {
      orderId,
      paymentId: payment.paymentId,
      accountId: payment.accountId,
      promoCode: pageCode(buyer.promoCode) ?? applied.value?.code ?? null,
      items,
      termsAgreement: payment.acceptedTermsUrl && termsAgreement(payment.acceptedTermsUrl),
    }
    // A paid Order's tickets become active, and are emailed, once its payment arrives.
    const ordered = held ? [] : await registrations.listOfOrder(tx, event, orderId, buyer.id)
    return ok({ event: toEvent<events.EventRow>(event), held, ordered })
  })
  if (!taken?.ok) return taken
  const { event, held } = taken.value
  if (held) {
    const checkout = await startCheckout(db, payments, event, held, buyer, baseUrl)
    return checkout.ok ? ok({ checkoutUrl: checkout.value }) : checkout
  }
  return ok({
    checkoutUrl: null,
    buyer: { ...shown, id: buyer.id },
    tickets: taken.value.ordered,
    event: { ...event, org: await orgOfEvent(db, event.organizationId) },
  })
}

export type OrderTicket = {
  id: string
  /** Tells Ticket Types apart: two of an Event's can share a name. */
  ticketTypeId: string
  ticketType: string
  look: TicketLook
  admits: Admission
  own: boolean
  attendeeName: string | null
  attendeeEmail: string | null
  /** Its place in its Order, and its Order's among the Buyer's for the Event. */
  number: number
  orderNumber: number
}

export type RegisteredEvent = ReturnType<typeof toEvent<events.EventRow>> & {
  org: Pick<Org, 'name' | 'supportEmail'>
}

/** Each email change can email an address the Buyer typed, so a ticket allows only a few. */
const maxAttendeeEmailChanges = 5

/**
 * Saves the details of the active ticket `registrationId`, from its `version`, until they close:
 * its whole `answers` and, unless left out, its Attendee. `person` is who claimed it, for the
 * answers alone, or its Buyer while it is unclaimed. Naming the Buyer's own email links the ticket
 * to them.
 * Undefined when the Event has no such ticket of theirs.
 */
export async function editTicket(
  db: Db,
  shortCode: string,
  registrationId: string,
  person: { id: string; email: string },
  version: number,
  details: { attendee?: TicketAttendee | undefined; answers: TicketAnswer[] },
): Promise<
  | Result<
      { version: number; change: TicketChange | null },
      | 'TICKET_CHECKED_IN'
      | 'TICKET_NOT_EDITABLE'
      | 'REGISTRATION_CLOSED'
      | 'DETAILS_CLOSED'
      | 'REGISTRATION_CONFLICT'
      | 'ATTENDEE_EMAIL_LIMIT'
      | 'GUEST_EMAIL_LIMIT'
    >
  | AnswerEditIssue
  | undefined
> {
  const now = new Date()
  const { attendee } = details
  const ownEmail = person.email.toLowerCase()
  const emailId = crypto.randomUUID()
  return events.withLockedEvent(db, { publicShortCode: shortCode }, async (tx, event) => {
    const found = await registrations.findOfPerson(tx, event, registrationId, person.id)
    if (!found) return undefined
    if (closedToRegistration(event, now)) return fail('REGISTRATION_CLOSED')
    if (detailsClosed(event, now)) return fail('DETAILS_CLOSED')
    if (found.checkedIn) return fail('TICKET_CHECKED_IN')
    const editable = attendee
      ? found.personId === null
      : found.personId === null || found.personId === person.id
    if (found.status !== 'active' || !editable) return fail('TICKET_NOT_EDITABLE')
    if (found.version !== version) return fail('REGISTRATION_CONFLICT')
    const issue = answerEditIssue(
      await answers.listAsked(tx, event),
      await answers.listForEdit(tx, event, found.id),
      details.answers,
    )
    if (issue) return issue
    const emailChanged = attendee !== undefined && attendee.email !== found.attendeeEmail
    let personId: string | null = null
    if (emailChanged) {
      if (found.attendeeEmailChanges >= maxAttendeeEmailChanges) return fail('ATTENDEE_EMAIL_LIMIT')
      const guests = attendee.email === ownEmail ? [] : [{ email: attendee.email, emailId }]
      if (await takeGuestEmails(tx, guests)) return fail('GUEST_EMAIL_LIMIT')
      if (attendee.email === ownEmail) personId = person.id
    }
    const saved = await registrations.edit(
      tx,
      event,
      found,
      attendee && {
        name: attendee.name,
        holder: { email: attendee.email, personId, emailChanged },
      },
    )
    await answers.replace(tx, event, { registrationId: found.id, answers: details.answers })
    return ok({
      version: saved.version,
      change: emailChanged
        ? {
            organizationId: event.organizationId,
            eventId: event.id,
            id: found.id,
            checkInToken: saved.checkInToken,
            email: attendee.email,
            ...(attendee.email === ownEmail
              ? { recipientId: person.id }
              : { invitedBy: person.id, emailId }),
          }
        : null,
    })
  })
}

/**
 * The details of the ticket `registrationId`, active or not, of the Org's Event with `shortCode`,
 * with the Event's questions, or undefined when it has no such ticket. Callers check the reader is
 * a Member: answers can be about health or religion.
 */
export function findTicketDetails(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
) {
  return answers.findTicketDetails(db, orgId, shortCode, registrationId)
}

/**
 * Corrects the details of the active ticket `registrationId` of the Org's Event with `shortCode`,
 * from its `version`, until the Event ends, also once details have closed: its whole `answers`,
 * where a required one may be missing, and the name of a named ticket, unless left out. Undefined
 * when the Event has no such ticket. Callers check the Member may.
 */
export function correctTicket(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  version: number,
  details: { name?: TicketAttendee['name'] | undefined; answers: TicketAnswer[] },
): Promise<
  | Result<
      { version: number },
      | EventClosed
      | 'TICKET_CHECKED_IN'
      | 'REGISTRATION_NOT_ACTIVE'
      | 'REGISTRATION_CONFLICT'
      | 'ANSWERS_OUTDATED'
    >
  | undefined
> {
  const now = new Date()
  const { name } = details
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const found = await registrations.findCheckIn(tx, event, registrationId)
    if (!found) return undefined
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    if (found.checkedIn) return fail('TICKET_CHECKED_IN')
    if (found.status !== 'active') return fail('REGISTRATION_NOT_ACTIVE')
    // Only its Buyer names an unnamed ticket, so a name for one comes from an outdated copy.
    const named = found.attendeeName !== null
    if (found.version !== version || (name !== undefined && !named))
      return fail('REGISTRATION_CONFLICT')
    if (!answersFit(await answers.listAsked(tx, event), details.answers))
      return fail('ANSWERS_OUTDATED')
    const saved = await registrations.edit(tx, event, found, name === undefined ? name : { name })
    await answers.replace(tx, event, { registrationId: found.id, answers: details.answers })
    return ok({ version: saved.version })
  })
}

export type TicketChange = {
  organizationId: string
  eventId: string
  id: string
  checkInToken: string
  email: string
} & ({ invitedBy: string; emailId: string } | { recipientId: string })

/**
 * Undefined unless the ticket has a question left to answer and details are open; `lastDay` is
 * null when they stay open until the Event ends. For an email, so it never says which or what.
 */
export async function openQuestionsOf(
  db: Db,
  ticket: { organizationId: string; eventId: string; id: string },
) {
  const event = await answers.findUnanswered(db, ticket)
  if (!event || detailsClosed(event, new Date())) return undefined
  return { lastDay: detailsLastDay(event) }
}

export async function changedTicketEmail(db: Db, change: TicketChange) {
  const inviting = 'invitedBy' in change
  const personId = inviting ? change.invitedBy : change.recipientId
  const person = (await findPersonsAsShown(db, [personId])).get(personId)
  if (!person || (!inviting && person.email.toLowerCase() !== change.email)) return
  const seat = await registrations.changedTicketForEmail(db, change)
  if (!seat) return
  const { ticketType, look, admits: admission, attendeeName } = seat
  const event = toEvent(seat.event)
  const now = new Date()
  const inPerson = event.location.kind === 'in_person'
  const admits = admitsCheckIns({ ...event, inPerson }, now)
  const onlineInvite = inviting && !inPerson && event.status === 'published' && now < event.endsAt
  if (!admits && !onlineInvite) return
  return {
    to: change.email,
    buyer: inviting ? person.name : null,
    questions: inviting ? await openQuestionsOf(db, change) : undefined,
    event: { ...event, org: await orgOfEvent(db, change.organizationId) },
    ticket: {
      id: change.id,
      attendeeEmail: change.email,
      attendeeName,
      ticketType,
      look,
      admits: admission,
      own: !inviting,
      token: admits ? change.checkInToken : null,
      claimed: !inviting,
    },
  }
}

/**
 * Cancels the active, free ticket `registrationId` for the Event with `shortCode`, until it
 * ends, as its Buyer or as the Attendee who claimed it; a paid one only the organizers
 * cancel. Returns whom to email, or null when that is the Person themselves. Undefined
 * when the Event has no such ticket of theirs.
 */
export function cancelRegistration(
  db: Db,
  shortCode: string,
  registrationId: string,
  person: Canceller,
): Promise<
  | Result<
      CancelledRegistration | null,
      'REGISTRATION_CLOSED' | 'REGISTRATION_PAID' | 'REGISTRATION_NOT_ACTIVE' | 'TICKET_CHECKED_IN'
    >
  | undefined
> {
  return cancelTicket(db, { publicShortCode: shortCode }, registrationId, person, {
    paid: 'REGISTRATION_PAID',
  })
}

/**
 * Cancels the Org's active ticket `registrationId` at its Event with `shortCode`, as the
 * organizer `organizer`, until the Event ends. Returns whom to email, or null when that is
 * the organizer themselves, or undefined when the Org's Event has no such ticket.
 * The organizer handles refunds in Stripe. Callers check the Member may.
 */
export function cancelAttendeeRegistration(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  organizer: Canceller,
): Promise<
  | Result<
      CancelledRegistration | null,
      'REGISTRATION_CLOSED' | 'REGISTRATION_NOT_ACTIVE' | 'TICKET_CHECKED_IN'
    >
  | undefined
> {
  return cancelTicket(db, { orgId, shortCode }, registrationId, organizer)
}

/** Who cancels a ticket: the signed-in Person's id and account email. */
type Canceller = { id: string; email: string }

/**
 * Cancels the Event's active ticket `registrationId`, unless checked in, until the Event
 * ends. `holder` limits it to a ticket the canceller bought or claimed, and refuses a paid
 * one with its reason; without it the canceller is an organizer.
 */
async function cancelTicket<R extends BusinessErrorCode = never>(
  db: Db,
  key: Parameters<typeof events.withLockedEvent>[1],
  registrationId: string,
  canceller: Canceller,
  holder?: { paid: R },
): Promise<
  | Result<
      CancelledRegistration | null,
      'REGISTRATION_CLOSED' | 'REGISTRATION_NOT_ACTIVE' | 'TICKET_CHECKED_IN' | R
    >
  | undefined
> {
  const now = new Date()
  const cancelled = await events.withLockedEvent(db, key, async (tx, event) => {
    const ticket = await registrations.findTicket(tx, event, registrationId)
    if (!ticket) return undefined
    const theirs = ticket.buyerId === canceller.id || ticket.personId === canceller.id
    if (holder && !theirs) return undefined
    switch (ticket.status) {
      case 'active':
        break
      case 'pending':
      case 'cancelled':
        return fail('REGISTRATION_NOT_ACTIVE')
      default:
        ticket.status satisfies never
    }
    if (ticket.checkedIn) return fail('TICKET_CHECKED_IN')
    const paid = ticket.priceCents > 0
    if (paid && holder) return fail(holder.paid)
    if (hasEnded(event, now)) return fail('REGISTRATION_CLOSED')
    await registrations.cancel(tx, event, ticket, canceller.id)
    const { title, startsAt, endsAt, timeZone } = event
    return ok({
      ticket,
      paid,
      orgId: event.organizationId,
      event: {
        title,
        startsAt,
        endsAt,
        timeZone,
        shortCode: event.shortCode,
        inPerson: event.onlineUrl === null,
      },
    })
  })
  if (!cancelled?.ok) return cancelled
  const { ticket, paid, orgId, event } = cancelled.value
  const buyers = await findPersonsAsShown(db, [ticket.buyerId])
  const buyer = buyers.get(ticket.buyerId)
  const to = recipientOf(ticket, buyers)
  if (!buyer || !to) throw new Error(`Person ${ticket.buyerId} not found`)
  if (to.id === canceller.id || to.email === canceller.email.toLowerCase()) return ok(null)
  return ok({
    to,
    paid,
    // Only a Buyer cancels a ticket held by someone else, short of the organizers.
    cancelledBy: holder ? buyer.name : null,
    org: await orgOfEvent(db, orgId),
    event: { ...event, slug: eventSlug(event.title, event.shortCode) },
  })
}

/**
 * A cancelled ticket's holder to tell, and about which Event of which Org; `cancelledBy` names
 * the Buyer who cancelled it, null when the Org did.
 */
export type CancelledRegistration = {
  to: NonNullable<ReturnType<typeof recipientOf>>
  paid: boolean
  cancelledBy: string | null
  org: Pick<Org, 'name' | 'supportEmail'>
  event: registrations.ListedEventRow & { slug: string; inPerson: boolean }
}

/** A seat's Check-in: when it was admitted, its `version`, and whether that was earlier. */
type CheckIn = { checkedInAt: Date; version: number; alreadyCheckedIn: boolean }

/** `dates` (`YYYY-MM-DD`) are those the ticket is for. */
type NotForToday = { ok: false; reason: 'TICKET_NOT_FOR_TODAY'; dates: string[] }

type SeatAdmission =
  | Exclude<Admission<string>, { kind: 'sessions' }>
  | { kind: 'sessions'; today: Pick<sessionPlaces.ListedSession, 'id' | 'title' | 'startsAt'>[] }

/** What `seat` admits to, and every date it does when `now` is on none of them. */
async function admissionAt(
  tx: events.EventTx,
  event: events.LockedEvent,
  seat: registrations.CheckInRow,
  now: Date,
): Promise<{ admits: SeatAdmission; otherDates: string[] | null }> {
  const { admits } = seat
  switch (admits.kind) {
    case 'event':
      return { admits, otherDates: null }
    case 'days': {
      const days = admittedDates(admits.days, event)
      return {
        admits: { kind: 'days', days },
        otherDates: coversNow(admits.days, event, now) ? null : days,
      }
    }
    case 'sessions': {
      const places = await sessionPlaces.listOf(tx, event, [seat.id])
      const picked = (await sessionPlaces.listSessions(tx, event))
        .filter(({ id }) => places.some(({ sessionId }) => sessionId === id))
        .sort(byAgendaOrder)
      const today = picked
        .filter(({ day }) => coversNow([day], event, now))
        .map(({ id, title, startsAt }) => ({ id, title, startsAt }))
      const days = [...new Set(picked.map(({ day }) => day))]
      return {
        admits: { kind: 'sessions', today },
        otherDates: today.length ? null : days.map((day) => sessionDate(event, day)),
      }
    }
  }
}

type RefusedAtSession =
  | 'SESSION_WITHOUT_CHECK_IN'
  | 'NO_PLACE_IN_SESSION'
  | 'TICKET_NOT_FOR_SESSION'

/**
 * Admits `seat` at the entrance of the locked Event, or at its Session `sessionId`, at the
 * server's time, unless the Event, the Session or the seat refuses it; a seat admitted there already
 * answers with that earlier time, on any day. Manual and scanned Check-ins both admit here, under
 * the Event lock, so a seat is marked once at each. `stale` refuses a seat not admitted yet, when it
 * was selected at an outdated version.
 */
async function admit<R extends BusinessErrorCode = never>(
  tx: events.EventTx,
  event: events.LockedEvent,
  seat: registrations.CheckInRow,
  sessionId: string | null,
  stale?: R,
  admission?: Awaited<ReturnType<typeof admissionAt>>,
): Promise<
  | Result<CheckIn, 'CHECK_IN_CLOSED' | 'REGISTRATION_NOT_ACTIVE' | RefusedAtSession | R>
  | NotForToday
> {
  // Read once the lock is held, so a Check-in that waited on another isn't dated before it.
  const now = new Date()
  const inPerson = event.onlineUrl === null
  if (!admitsCheckIns({ ...event, inPerson }, now)) return fail('CHECK_IN_CLOSED')
  if (seat.status !== 'active') return fail('REGISTRATION_NOT_ACTIVE')
  if (sessionId !== null) return admitToSession(tx, event, seat, sessionId, now, stale)
  if (seat.checkedInAt)
    return ok({ checkedInAt: seat.checkedInAt, version: seat.version, alreadyCheckedIn: true })
  if (stale) return fail(stale)
  const { otherDates: dates } = admission ?? (await admissionAt(tx, event, seat, now))
  if (dates) return { ok: false, reason: 'TICKET_NOT_FOR_TODAY', dates }
  const saved = await registrations.setCheckedIn(tx, event, seat, now)
  return ok({ checkedInAt: now, version: saved, alreadyCheckedIn: false })
}

/** Where the Session has no limit, a seat it covers that didn't choose it gets the place too. */
async function admitToSession<R extends BusinessErrorCode>(
  tx: events.EventTx,
  event: events.LockedEvent,
  seat: registrations.CheckInRow,
  sessionId: string,
  now: Date,
  stale?: R,
): Promise<Result<CheckIn, RefusedAtSession | R>> {
  const session = await sessionPlaces.findSession(tx, event, sessionId)
  if (session?.entry !== 'chosen') return fail('SESSION_WITHOUT_CHECK_IN')
  const place = await placeOf(tx, event, seat.id, sessionId)
  if (place?.checkedInAt)
    return ok({ checkedInAt: place.checkedInAt, version: seat.version, alreadyCheckedIn: true })
  if (stale) return fail(stale)
  const refusal = place ? null : refusalAtDoor(seat, session, event)
  if (refusal) return fail(refusal)
  await sessionPlaces.checkIn(tx, event, { registrationId: seat.id, sessionId }, now)
  const version = await registrations.raiseVersion(tx, event, seat)
  return ok({ checkedInAt: now, version, alreadyCheckedIn: false })
}

async function placeOf(
  tx: events.EventTx,
  event: events.LockedEvent,
  registrationId: string,
  sessionId: string,
) {
  const places = await sessionPlaces.listOf(tx, event, [registrationId])
  return places.find((place) => place.sessionId === sessionId)
}

/**
 * Checks in the active seat `registrationId` of the Org's Event with `shortCode`, as selected
 * at its `version`, at the server's time. A seat admitted already answers with that earlier
 * time. Undefined when the Org's Event has no such seat. Any Member may.
 */
export function checkInAttendee(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  version: number,
  sessionId: string | null,
): Promise<
  | Result<
      CheckIn,
      'CHECK_IN_CLOSED' | 'REGISTRATION_NOT_ACTIVE' | 'REGISTRATION_CONFLICT' | RefusedAtSession
    >
  | NotForToday
  | undefined
> {
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const seat = await registrations.findCheckIn(tx, event, registrationId)
    if (!seat) return undefined
    const stale = seat.version === version ? undefined : 'REGISTRATION_CONFLICT'
    return admit(tx, event, seat, sessionId, stale)
  })
}

/** A ticket's check-in token is a UUID; anything else scanned is no ticket's. */
const checkInToken = z.uuid()

/**
 * Checks in the seat whose QR code, as scanned, is `token` at the Org's Event with `shortCode`,
 * as `checkInAttendee` does. The code is resolved under the Event lock, so one replaced by a
 * new holder or a claim no longer admits. Names the seat for the door: its Attendee, or its
 * Buyer while it is unnamed, its Ticket Type and what it admits to. A code that isn't one of the Event's current
 * ones is refused alike, whoever's it is. Undefined when the Org has no such Event. Any Member may.
 */
export async function checkInByCode(
  db: Db,
  orgId: string,
  shortCode: string,
  token: string,
  sessionId: string | null,
): Promise<
  | Result<
      CheckIn & ScannedSeat,
      'TICKET_CODE_UNKNOWN' | 'CHECK_IN_CLOSED' | 'REGISTRATION_NOT_ACTIVE' | RefusedAtSession
    >
  | NotForToday
  | undefined
> {
  const parsed = checkInToken.safeParse(token)
  const admitted = await events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    if (!parsed.success) return fail('TICKET_CODE_UNKNOWN')
    const seat = await registrations.findCheckInByToken(tx, event, parsed.data)
    if (!seat) return fail('TICKET_CODE_UNKNOWN')
    const admission =
      sessionId === null ? await admissionAt(tx, event, seat, new Date()) : undefined
    const checkIn = await admit<never>(tx, event, seat, sessionId, undefined, admission)
    if (!checkIn.ok) return checkIn
    return ok({ ...checkIn.value, seat, admits: admission?.admits ?? null })
  })
  if (!admitted?.ok) return admitted
  const { seat, ...checkIn } = admitted.value
  const buyer =
    seat.attendeeName === null
      ? (await findPersonsAsShown(db, [seat.buyerId])).get(seat.buyerId)
      : undefined
  return ok({
    ...checkIn,
    registrationId: seat.id,
    name: seat.attendeeName,
    ...(buyer ? { buyer } : {}),
    ticketType: seat.ticketType,
  })
}

/** A scanned seat as the door sees it: its Attendee's name, or null and its Buyer. */
type ScannedSeat = {
  registrationId: string
  name: string | null
  buyer?: { name: string; email: string }
  ticketType: string
  /** Null at a Session's door, which doesn't show it. */
  admits: SeatAdmission | null
}

/**
 * Clears the Check-in of the active seat `registrationId` of the Org's Event with `shortCode`,
 * as selected at its `version`, even after the Event ends. Undefined when the Org's Event has
 * no such seat. Any Member may.
 */
export function undoCheckIn(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  version: number,
  sessionId: string | null,
): Promise<
  Result<{ version: number }, 'REGISTRATION_NOT_ACTIVE' | 'REGISTRATION_CONFLICT'> | undefined
> {
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const seat = await registrations.findCheckIn(tx, event, registrationId)
    if (!seat) return undefined
    if (seat.status !== 'active') return fail('REGISTRATION_NOT_ACTIVE')
    // A repeated or stale Undo must not clear a later Check-in.
    if (seat.version !== version) return fail('REGISTRATION_CONFLICT')
    if (sessionId !== null) {
      const place = await placeOf(tx, event, seat.id, sessionId)
      if (!place?.checkedInAt) return fail('REGISTRATION_CONFLICT')
      await sessionPlaces.undoCheckIn(tx, event, place)
      return ok({ version: await registrations.raiseVersion(tx, event, seat) })
    }
    if (!seat.checkedInAt) return fail('REGISTRATION_CONFLICT')
    return ok({ version: await registrations.setCheckedIn(tx, event, seat, null) })
  })
}

export async function findRegistration(db: Db, shortCode: string, personId: string) {
  const found = await registrations.findCurrentRegistration(db, shortCode, personId)
  return {
    registered: found?.registered ?? false,
    hasTickets: found?.hasTickets ?? false,
    buysAgain: found?.buysAgain ?? false,
    paid: found?.paid ?? false,
    paymentPending: found?.paymentPending ?? false,
    canResumeCheckout: found?.canResumeCheckout ?? false,
    cancelled: !!found?.cancelled && !found.registered && !found.paymentPending,
  }
}

type PublicEvent = NonNullable<Awaited<ReturnType<typeof findPublishedEvent>>>

/**
 * The Person's tickets for `event`. What they may change of one, answers included, is its `edit`.
 * Once details close, `closed` is what they may read of it. Null for what isn't theirs to see.
 * Its `number` and `orderNumber`, as on its PDF, are null where there is only one.
 */
export async function listVisibleTickets(
  db: Db,
  event: Pick<PublicEvent, 'shortCode' | 'detailsClosed' | 'questions' | 'sessions'>,
  personId: string,
  orderId?: string,
) {
  const { shortCode, questions, detailsClosed: closed } = event
  // Read the Order first so a completed Checkout always includes the newly activated tickets.
  const found = await registrations.findCheckoutOrder(db, shortCode, personId, orderId)
  const rows = await registrations.listVisibleTickets(db, shortCode, personId)
  // Read after the versions: a save in between is then refused as stale, never overwritten.
  const given =
    questions.length && rows.some((row) => row.details && (closed || !row.checkedIn))
      ? await answers.listOfPerson(db, shortCode, personId)
      : undefined
  const chosen = await sessionPlaces.listOfPerson(db, { shortCode }, personId)
  // The public page lists none while the agenda is hidden.
  const choosing =
    event.sessions.length && rows.some((row) => row.details)
      ? await listTicketsWithChoices(db, shortCode, personId)
      : undefined
  const checkout = found && { id: found.id, status: found.status }
  // A pending Order has no tickets here yet, but its Buyer may need to ask about the payment.
  const orgId = rows[0]?.orgId ?? (found?.status === 'pending' ? found.orgId : undefined)
  const supportEmail = orgId === undefined ? null : await supportEmailOf(db, orgId)
  const joinLink = rows.find((row) => row.joinLink)?.joinLink ?? null
  const invoices = new Map<string, string>()
  const payments = new Map<string, ReturnType<typeof refundedOrderOf>>()
  const tickets = rows.map(
    ({ orgId: _, joinLink: __, invoiced, paidCents, refundedCents, details: held, ...ticket }) => {
      if (invoiced && ticket.orderId && !invoices.has(ticket.orderId))
        invoices.set(ticket.orderId, ticket.id)
      if (paidCents !== null && ticket.orderId)
        payments.set(ticket.orderId, refundedOrderOf({ amountCents: paidCents, refundedCents }))
      const details = held && { ...held, answers: given?.get(ticket.id) ?? [] }
      // Its Attendee changes nothing but answers.
      const editable = !ticket.own || questions.length > 0
      const { orderId } = ticket
      return {
        ...ticket,
        /** Those it has a place in, in agenda order; none while the agenda is hidden. */
        sessions: (chosen.get(ticket.id) ?? []).sort(byAgendaOrder),
        /** Whether the Person may change them and has one to take or give up. */
        changesSessions: choosing?.has(ticket.id) ?? false,
        number: rows.filter((row) => row.orderId === orderId).length > 1 ? ticket.number : null,
        orderNumber: rows.some((row) => row.orderId && row.orderId !== orderId)
          ? ticket.orderNumber
          : null,
        edit: editable && !closed && !ticket.checkedIn ? details : null,
        closed: closed ? details : null,
      }
    },
  )
  return {
    tickets,
    supportEmail,
    joinLink,
    checkout,
    invoices: Array.from(invoices, ([orderId, registrationId]) => ({ orderId, registrationId })),
    payments: Array.from(payments, ([orderId, payment]) => ({ orderId, ...payment })),
  }
}

/**
 * The QR codes the Person may show at the door of the Event with `shortCode`: their own
 * active seats, and the Buyer's unclaimed ones, while the Event admits Check-ins.
 */
export async function listTicketCodes(db: Db, shortCode: string, personId: string) {
  const now = new Date()
  const seats = await registrations.listTicketCodes(db, shortCode, personId)
  return seats
    .filter(({ event }) => admitsCheckIns({ ...event, inPerson: event.onlineUrl === null }, now))
    .map(({ event: _, ...seat }) => seat)
}

/** The Event with its join link, until it ends, for a Person who holds an active ticket for it. */
export async function findHeldEvent(db: Db, shortCode: string, personId: string) {
  const held = await registrations.findHeldEvent(db, shortCode, personId)
  return held && toEvent(held)
}

/**
 * Recheck the recipient after commit. Skip a stale address entirely. A null `token` still
 * allows the invitation, e.g. for an online Event. Each one's `sessions` are those it has a place
 * in, in agenda order; none while the agenda is hidden.
 */
export async function orderEmailCodes(
  db: Db,
  event: RegisteredEvent,
  buyer: { id: string; email: string },
  tickets: OrderTicket[],
  guestEmail: string | null,
) {
  const seats = await registrations.ticketsForEmail(
    db,
    event,
    buyer.id,
    tickets.map((ticket) => ticket.id),
    guestEmail,
  )
  const recipient = guestEmail ?? buyer.email.toLowerCase()
  // A guest's email is about one ticket. The Buyer's can be about many.
  const recipientId = guestEmail === null ? buyer.id : seats[0]?.personId
  if (recipientId) {
    const current = (await findPersonsAsShown(db, [recipientId])).get(recipientId)
    if (current?.email.toLowerCase() !== recipient) return undefined
  }
  const places = await sessionPlaces.listOfPerson(
    db,
    { registrationIds: seats.map(({ id }) => id) },
    buyer.id,
  )
  const codes = new Map<
    string,
    { token: string | null; claimed: boolean; sessions: sessionPlaces.ListedSession[] }
  >()
  const now = new Date()
  for (const seat of seats) {
    const ticket = tickets.find((ticket) => ticket.id === seat.id)
    if (ticket?.attendeeEmail !== seat.attendeeEmail) continue
    const admits = admitsCheckIns({ ...seat.event, inPerson: seat.event.onlineUrl === null }, now)
    codes.set(seat.id, {
      token: admits ? seat.checkInToken : null,
      claimed: seat.personId !== null,
      sessions: (places.get(seat.id) ?? []).sort(byAgendaOrder),
    })
  }
  return codes
}

/** The Events the Person has tickets for, each with its Org's name and the ticket to show in front. */
export async function listRegisteredEvents(
  db: Db,
  personId: string,
  input: PageInput & Pick<Parameters<typeof registrations.listOfPerson>[2], 'section'>,
) {
  const { items, nextCursor } = await registrations.listOfPerson(db, personId, input)
  const toPick = items.filter(({ admits }) => admits.kind === 'sessions')
  const [names, picked] = await Promise.all([
    orgNamesOf(
      db,
      items.map((event) => event.organizationId),
    ),
    sessionPlaces.listOfPerson(
      db,
      { registrationIds: toPick.map(({ registrationId }) => registrationId) },
      personId,
    ),
  ])
  return {
    nextCursor,
    items: items.map(({ id: _, organizationId, registrationId, ...event }) => ({
      ...event,
      /** Those of the ticket in front, when it is for a number of them, in agenda order. */
      sessions: (picked.get(registrationId) ?? []).sort(byAgendaOrder),
      orgName: names.get(organizationId) ?? '',
      slug: eventSlug(event.title, event.shortCode),
    })),
  }
}

/**
 * The Registrations, pending, active and cancelled, for the Org's Event with
 * `shortCode`, newest first, a page at a time, with each attendee's name and
 * email, its Ticket Type, the price they hold and, unless they bought it, its
 * Buyer, and how many paid Orders of the Event still need a refund. A non-blank
 * `search` keeps the seats whose Attendee or Buyer has it, trimmed and taken
 * literally, in their name or email, ignoring case. `attendance` keeps only the
 * active seats checked in, or not, and `unanswered` only those without an answer to that
 * `question`, unless the Event has none with that id. `sessionId` keeps only the pending and active
 * seats with a place in that Session, and `attendance` is then about their Check-in there. `payments` links each payment and invoice in the
 * provider's dashboard; null for a reader who may not refund it. Callers check that
 * the reader may see the Registrations.
 */
export async function listRegistrationsOfEvent(
  db: Db,
  payments: Payments | null,
  orgId: string,
  shortCode: string,
  {
    search = '',
    attendance,
    unanswered,
    sessionId,
    ...page
  }: PageInput & {
    search?: string | undefined
    attendance?: AttendanceFilter | undefined
    unanswered?: string | undefined
    sessionId?: string | undefined
  },
) {
  const text = search.trim()
  const question = unanswered
    ? await questions.findOfEvent(db, orgId, shortCode, unanswered)
    : undefined
  const { items, nextCursor, needsRefundCount } = await registrations.listOfEvent(
    db,
    orgId,
    shortCode,
    page,
    {
      search: text
        ? { text, buyerIds: await buyersMatching(db, orgId, shortCode, text) }
        : undefined,
      attendance,
      unanswered: question?.id,
      sessionId,
    },
  )
  const persons = await findPersonsAsShown(
    db,
    items.flatMap((item) => (item.personId === item.buyerId ? [] : [item.buyerId])),
  )
  return {
    items: items.map((item) => {
      const { id, personId, buyerId, status, priceCents, createdAt, payment } = item
      return {
        id,
        name: item.attendeeName,
        email: item.attendeeEmail,
        ticketType: item.ticketType,
        look: item.look,
        ...(personId === null ? { unclaimed: true as const } : {}),
        ...(personId === buyerId ? {} : { buyer: persons.get(buyerId) }),
        registeredAt: createdAt,
        status,
        checkedInAt: item.checkedInAt,
        checkedInAtSession: item.checkedInAtSession,
        sessionCheckIns: item.sessionCheckIns,
        version: item.version,
        priceCents,
        paymentUrl: payment?.paymentId
          ? (payments?.paymentUrl(payment.accountId, payment.paymentId) ?? null)
          : null,
        invoiceUrl: payment?.invoiceId
          ? (payments?.invoiceUrl(payment.accountId, payment.invoiceId) ?? null)
          : null,
        payment: payment && paidOrderOf(payment, status),
        checkCreditNote: checksCreditNote(payment),
      }
    }),
    nextCursor,
    needsRefundCount,
    question,
  }
}

/**
 * The Org's Event's Buyers whose name or email, as the attendee list shows them, contains
 * `text`, ignoring case. Those live in `identity`, so they are matched here rather than joined.
 */
async function buyersMatching(db: Db, orgId: string, shortCode: string, text: string) {
  // Σ can end a search prefix but sit in the middle of a name.
  const fold = (value: string) => value.toLowerCase().replaceAll('ς', 'σ')
  const needle = fold(text)
  const has = (value: string) => fold(value).includes(needle)
  const buyerIds = await registrations.listBuyerIdsOfEvent(db, orgId, shortCode)
  const buyers = await findPersonsAsShown(db, buyerIds)
  return buyerIds.filter((id) => {
    const buyer = buyers.get(id)
    return buyer !== undefined && (has(buyer.name) || has(buyer.email))
  })
}

/**
 * How many active seats at the Org's Event with `shortCode` are checked in, out of all of
 * them, on every page and whatever the list's search; null when the Org has no such Event.
 * Callers check that the reader may see the Registrations.
 */
export function attendanceOfEvent(db: Db, orgId: string, shortCode: string) {
  return registrations.countAttendance(db, orgId, shortCode)
}

/** A Registration as the Event's attendee list shows it: its `status` says whether it is still active. */
export type Attendee = Awaited<ReturnType<typeof listRegistrationsOfEvent>>['items'][number]
