import { ORPCError, type ORPCErrorConstructorMap } from '@orpc/server'
import {
  addPerformer,
  addPresetQuestion,
  addPromoCode,
  addQuestion,
  addSession,
  addTicketType,
  attendanceFilters,
  attendanceOfEvent,
  type CancelledRegistration,
  cancelAttendeeRegistration,
  cancelEvent,
  cancelRegistration,
  changeAttendeeSessions,
  changeEventStatus,
  changeSessions,
  checkInAttendee,
  checkInByCode,
  copyPerformer,
  correctTicket,
  countAnswers,
  createEvent,
  deletePromoCode,
  deleteSession,
  deleteTicketType,
  detailsCloseDays,
  editTicket,
  eventImageSlots,
  findAttendeeSessions,
  findDraftPreview,
  findEvent,
  findHeldEvent,
  findInvoiceUrl,
  findOrgMembership,
  findPerformerMatches,
  findPublishedEvent,
  findPublishedPerformer,
  findRegistration,
  findSessionChoices,
  findTicketDetails,
  listEventsOfOrg,
  listPerformers,
  listPromoCodes,
  listQuestions,
  listRegisteredEvents,
  listRegistrationsOfEvent,
  listSessions,
  listTicketCodes,
  listTicketTypes,
  listUpcomingEventsOfMember,
  listVisibleTickets,
  type Mailer,
  orderTickets,
  orderTimes,
  pageByDate,
  pageByName,
  performerInput,
  questionEdit,
  questionInput,
  questionPresets,
  registerForEvent,
  removePerformer,
  removeQuestion,
  reorderPerformers,
  reorderQuestions,
  searchInput,
  sessionInput,
  setAgendaShown,
  setDetailsClose,
  setEventImage,
  setPerformerPhoto,
  startCheckoutAgain,
  statusTargets,
  ticketAnswers,
  ticketAttendee,
  turnPromoCode,
  undoCheckIn,
  updateEvent,
  updatePerformer,
  updatePromoCode,
  updateQuestion,
  updateSession,
  updateTicketType,
} from '@venuta/core'
import { z } from 'zod'
import { canManageEvents } from '#/auth/roles'
import { businessErrors, errorsFor, orThrow } from '#/lib/business-errors'
import { calendarFile } from '#/modules/event/calendar-file'
import { managedImageUrl, withCoverUrl, withImageUrls } from '#/modules/event/event-image-url'
import { eventFormInput } from '#/modules/event/event-input'
import { linkPreview } from '#/modules/event/link-preview.server'
import { promoCodeFormEdit, promoCodeFormInput } from '#/modules/event/promo-code-input'
import {
  claimWaitingTickets,
  sendAfterCommit,
  sendChangedTicket,
  sendOrderEmails,
} from '#/modules/event/send-after-commit'
import { promoCodeStarts } from '#/modules/event/shown-promo-code'
import { dateList } from '#/modules/event/ticket-date'
import { salesNotStartedText } from '#/modules/event/ticket-sales'
import { ticketTypeFormInput } from '#/modules/event/ticket-type-input'
import { withPhotoUrl } from '#/modules/identity/photo-url'
import { logoUrl } from '#/modules/organization/logo-url'
import { authed, type ORPCContext, orgScopedWith, pub } from '#/orpc/procedures'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

const code = z.string()
/** The `version` of the Event, Ticket Type, question, Performer or Session the change was made from; an outdated one is refused. */
const version = z.number().int().nonnegative()
const ticketTypeId = z.string()
const promoCodeId = z.string()
/** The Performer's `id` on its Event, never the one its copies on other Events share. */
const performerId = z.string()
const sessionId = z.string()
const questionId = z.string()
/** Whether the buyer of a paid Ticket Type asks for an invoice; a free one ignores it. */
const needsInvoice = z.boolean().default(false)

/** Any text: one that can't be a code is just invalid, and must not fail the page. */
const promoCode = z.string()
const pagePromoCode = promoCode.nullable().default(null)

/** Which of the Order's tickets a refusal is about, counted from 1 across its Ticket Types. */
const refusedTicket = z.object({ ticket: z.number().int().positive() })

const registeringErrors = {
  ...errorsFor(
    'REGISTRATION_CLOSED',
    'EVENT_CONFLICT',
    'SOLD_OUT',
    'TICKET_SALES_NOT_STARTED',
    'TICKET_SALES_ENDED',
    'ALREADY_REGISTERED',
    'TERMS_NOT_ACCEPTED',
    'ORGANIZER_CANNOT_TAKE_PAYMENTS',
    'ANSWERS_OUTDATED',
    'PROMO_CODE_INVALID',
    'PROMO_CODE_ENDED',
    'PROMO_CODE_NOT_STARTED',
    'PROMO_CODE_USED_UP',
    'AGENDA_HIDDEN',
  ),
  ATTENDEE_REQUIRED: { ...businessErrors.ATTENDEE_REQUIRED, data: refusedTicket },
  GUEST_EMAIL_LIMIT: { ...businessErrors.GUEST_EMAIL_LIMIT, data: refusedTicket },
  ANSWER_REQUIRED: {
    ...businessErrors.ANSWER_REQUIRED,
    data: refusedTicket.extend({ questionId: z.string() }),
  },
  SESSION_FULL: { ...businessErrors.SESSION_FULL, data: refusedTicket },
  SESSION_STARTED: { ...businessErrors.SESSION_STARTED, data: refusedTicket },
  SESSION_NOT_OFFERED: { ...businessErrors.SESSION_NOT_OFFERED, data: refusedTicket },
  SESSION_MOVED: { ...businessErrors.SESSION_MOVED, data: refusedTicket },
  SESSION_COUNT_WRONG: { ...businessErrors.SESSION_COUNT_WRONG, data: refusedTicket },
}

const changingSessionsErrors = [
  'EVENT_CANCELLED',
  'EVENT_ENDED',
  'REGISTRATION_NOT_ACTIVE',
  'REGISTRATION_CONFLICT',
  'AGENDA_HIDDEN',
  'SESSION_FULL',
  'SESSION_STARTED',
  'SESSION_CHECKED_IN',
  'SESSION_NOT_OFFERED',
  'SESSION_COUNT_WRONG',
] as const

const checkInErrors = [
  'CHECK_IN_CLOSED',
  'REGISTRATION_NOT_ACTIVE',
  'TICKET_NOT_FOR_TODAY',
  'SESSION_WITHOUT_CHECK_IN',
  'NO_PLACE_IN_SESSION',
  'TICKET_NOT_FOR_SESSION',
] as const

type PublicPage = NonNullable<Awaited<ReturnType<typeof findPublishedEvent>>>

/** A public page's Event with its images' URLs instead of their keys. */
function withPublicImageUrls(context: ORPCContext, event: PublicPage) {
  const { logo, ...org } = event.org
  return {
    // The cover is only blurred behind the page, so the small one does.
    ...withImageUrls(context, event, 'card'),
    org: { ...org, logoUrl: logoUrl(context, { logo }) },
    performers: event.performers.map((performer) => withPhotoUrl(context, performer)),
  }
}

/**
 * An Org's Events: every Member reads them, owners and admins create and change
 * them. A Published Event is also public, and any signed-in Person registers for it.
 */
export const event = {
  /** The Org's Events, latest start first, a page at a time. */
  listOfOrg: orgScopedWith(pageByDate.shape).handler(async ({ context, input }) => {
    const { items, nextCursor } = await listEventsOfOrg(context.getDb(), context.org.id, input)
    return { items: items.map((item) => withCoverUrl(context, item, 'card')), nextCursor }
  }),

  /** The soonest upcoming Events, Drafts too, of every Org the caller is a Member of, for home. */
  upcomingOfOrgs: authed.handler(({ context }) =>
    listUpcomingEventsOfMember(context.getDb(), context.person.id),
  ),

  /** The Org's Event with short code `code`. */
  get: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const found = await findEvent(context.getDb(), context.org.id, input.code)
    if (!found) throw new ORPCError('NOT_FOUND')
    return withImageUrls(context, found)
  }),

  /**
   * The Org's Draft with short code `code` as `getPublished` will show it to a visitor, for
   * every Member, and not found for anyone else. Without `viewer`, so not even a Member gets
   * the join link here.
   */
  preview: orgScopedWith({ code }, { signedOut: 'NOT_FOUND' }).handler(
    async ({ context, input }) => {
      const draft = await findDraftPreview(context.getDb(), context.org.id, input.code)
      if (!draft) throw new ORPCError('NOT_FOUND')
      return { event: withPublicImageUrls(context, draft) }
    },
  ),

  /**
   * The Published Event with short code `code`, for anyone. `viewer` is set for
   * a signed-in Person, with whether their Registration is active, pending
   * or cancelled; only a Member of its Org gets the join link here. Prices
   * are after `promoCode` while it works.
   */
  getPublished: pub
    .input(z.object({ code, promoCode: promoCode.optional() }))
    .handler(async ({ context, input }) => {
      const db = context.getDb()
      const published = await findPublishedEvent(db, input.code, input.promoCode)
      if (!published) throw new ORPCError('NOT_FOUND')
      const shown = withPublicImageUrls(context, published)
      const shared = { event: shown, linkPreview: linkPreview(context, published) }
      if (!context.person) return { ...shared, viewer: null }
      // Someone may have bought them a ticket since they signed in.
      await claimWaitingTickets({ ...context, db }, context.person)
      const [membership, registration] = await Promise.all([
        findOrgMembership(db, published.org.slug, context.person.id),
        findRegistration(db, input.code, context.person.id),
      ])
      const managed = membership && (await findEvent(db, membership.org.id, input.code))
      const memberJoinLink = managed?.location.kind === 'online' ? managed.location.url : null
      return {
        ...shared,
        viewer: {
          ...registration,
          member: Boolean(membership),
          joinLink: memberJoinLink,
        },
      }
    }),

  /** The Performer `performerId` of the Published Event with short code `code`, for anyone. */
  getPublishedPerformer: pub
    .input(z.object({ code, performerId }))
    .handler(async ({ context, input }) => {
      const db = context.getDb()
      const [found, published] = await Promise.all([
        findPublishedPerformer(db, input.code, input.performerId),
        findPublishedEvent(db, input.code),
      ])
      if (!found || !published) throw new ORPCError('NOT_FOUND')
      return {
        ...found,
        performer: withPhotoUrl(context, found.performer),
        linkPreview: linkPreview(context, published, found.performer),
      }
    }),

  getTickets: authed
    .input(z.object({ code, orderId: z.string().min(1).max(100).optional() }))
    .handler(async ({ context, input }) => {
      const db = context.getDb()
      const published = await findPublishedEvent(db, input.code)
      if (!published) throw new ORPCError('NOT_FOUND')
      // Someone may have bought them a ticket since they signed in.
      await claimWaitingTickets({ ...context, db }, context.person)
      const page = await listVisibleTickets(db, published, context.person.id, input.orderId)
      const listed = await listRegisteredEvents(db, context.person.id, {
        section: { shortCode: input.code },
        limit: 1,
      })
      const [item] = listed.items
      return {
        event: {
          slug: published.slug,
          startsAt: published.startsAt,
          endsAt: published.endsAt,
          timeZone: published.timeZone,
          currency: published.currency,
          questions: published.questions,
          detailsLastDay: published.detailsLastDay,
          onSale: published.status === 'published' && published.sales.state === 'on_sale',
        },
        /** The Event as `listPersonal` lists it, or null when the Person has no ticket for it. */
        item: item ? withImageUrls(context, item, 'card') : null,
        ...page,
      }
    }),

  /**
   * The check-in token of each seat whose QR code the signed-in Person may show at the door
   * of the Event with short code `code`: their own active seats, and the Buyer's unclaimed
   * ones, while it admits Check-ins. Apart from `getPublished`, so no server-rendered page
   * carries them.
   */
  ticketCodes: authed
    .input(z.object({ code }))
    .handler(({ context, input }) =>
      listTicketCodes(context.getDb(), input.code, context.person.id),
    ),

  /** The emailed calendar file. It can have the join link, so only an active ticket's holder gets it. */
  ticketCalendar: authed
    .route({ method: 'GET', path: '/my-tickets/{code}/calendar' })
    .input(z.object({ code }))
    .handler(async ({ context, input }) => {
      const held = await findHeldEvent(context.getDb(), input.code, context.person.id)
      if (!held) throw new ORPCError('NOT_FOUND')
      const { filename, contentType, content } = calendarFile(held, context.baseUrl)
      return new File([content], filename, { type: contentType })
    }),

  /** Places a free Order or starts Checkout for a paid Order. */
  register: authed
    .input(
      z.object({
        code,
        tickets: orderTickets,
        times: orderTimes,
        repeat: z.boolean().default(false),
        forMe: z.boolean().default(false),
        acceptedTermsUrl: z.string().nullable().default(null),
        needsInvoice,
        promoCode: pagePromoCode,
      }),
    )
    .errors(registeringErrors)
    .handler(async ({ context, input, errors }) => {
      const result = await registerForEvent(
        context.getDb(),
        context.payments,
        input.code,
        input.tickets,
        {
          ...context.person,
          times: input.times,
          repeat: input.repeat,
          forMe: input.forMe,
          acceptedTermsUrl: input.acceptedTermsUrl,
          needsInvoice: input.needsInvoice,
          promoCode: input.promoCode,
        },
        context.baseUrl,
        (url) => m.checkout_terms_agreement({ url }),
      )
      return answerRegistration(context, input.code, result, errors)
    }),

  /**
   * Starts the signed-in Person's unpaid Checkout for the Event with short code
   * `code` again: expires the old one and answers as `register` does. Refused
   * with ALREADY_REGISTERED when they paid the old one first, and with
   * TERMS_NOT_ACCEPTED when the Org's terms URL has changed since.
   */
  startCheckoutAgain: authed
    .input(z.object({ code, needsInvoice, promoCode: pagePromoCode }))
    .errors(registeringErrors)
    .handler(async ({ context, input, errors }) => {
      const result = await startCheckoutAgain(
        context.getDb(),
        context.payments,
        input.code,
        { ...context.person, needsInvoice: input.needsInvoice, promoCode: input.promoCode },
        context.baseUrl,
        (url) => m.checkout_terms_agreement({ url }),
      )
      return answerRegistration(context, input.code, result, errors)
    }),

  /**
   * Saves the details of the ticket `registrationId` for the Event with short code `code`: all its
   * answers and, for the Buyer of an unclaimed one, its Attendee, whose new address is emailed.
   */
  editTicket: authed
    .input(
      z.object({
        code,
        registrationId: z.string(),
        version,
        attendee: ticketAttendee.optional(),
        answers: ticketAnswers,
      }),
    )
    .errors(
      errorsFor(
        'TICKET_CHECKED_IN',
        'TICKET_NOT_EDITABLE',
        'REGISTRATION_CLOSED',
        'DETAILS_CLOSED',
        'REGISTRATION_CONFLICT',
        'ATTENDEE_EMAIL_LIMIT',
        'GUEST_EMAIL_LIMIT',
        'ANSWERS_OUTDATED',
        'ANSWER_REQUIRED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      const result = await editTicket(
        context.getDb(),
        input.code,
        input.registrationId,
        context.person,
        input.version,
        input,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      if (!result.ok && result.reason === 'ANSWER_REQUIRED') {
        throw errors.ANSWER_REQUIRED({
          message: m.registration_answer_kept({ question: result.label }),
        })
      }
      const { version, change } = orThrow(result, errors)
      if (change) await sendChangedTicket({ ...context, db: context.getDb() }, change)
      return { version }
    }),

  /**
   * The Sessions of the ticket `registrationId` for the Event with short code `code`, and those it
   * can choose, for the signed-in Person who holds it.
   */
  sessionChoices: authed
    .input(z.object({ code, registrationId: z.string() }))
    .handler(async ({ context, input }) => {
      const { getDb, person } = context
      const found = await findSessionChoices(getDb(), input.code, input.registrationId, person.id)
      if (!found) throw new ORPCError('NOT_FOUND')
      return found
    }),

  /**
   * Gives the ticket `registrationId`, which the signed-in Person holds, places in exactly
   * `sessionIds`. A refusal changes nothing.
   */
  changeSessions: authed
    .input(z.object({ code, registrationId: z.string(), version, sessionIds: z.array(sessionId) }))
    .errors(errorsFor(...changingSessionsErrors, 'TICKET_NOT_EDITABLE'))
    .handler(async ({ context, input, errors }) => {
      const result = await changeSessions(
        context.getDb(),
        input.code,
        input.registrationId,
        context.person.id,
        input.version,
        input.sessionIds,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      refuseSession(result, errors)
      return orThrow(result, errors)
    }),

  /** Stripe's hosted invoice for the signed-in Buyer's Order. */
  invoiceUrl: authed
    .input(z.object({ registrationId: z.string() }))
    .errors(errorsFor('PAYMENTS_NOT_CONFIGURED', 'PAYMENT_ACCOUNT_UNREACHABLE'))
    .handler(async ({ context, input, errors }) => {
      const result = await findInvoiceUrl(
        context.getDb(),
        context.payments,
        input.registrationId,
        context.person.id,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /**
   * Cancels the free ticket `registrationId` for the Event with short code `code`, which the
   * signed-in Person bought or claimed, and emails its holder unless that is them.
   */
  cancelRegistration: authed
    .input(z.object({ code, registrationId: z.string() }))
    .errors(
      errorsFor(
        'REGISTRATION_CLOSED',
        'REGISTRATION_PAID',
        'REGISTRATION_NOT_ACTIVE',
        'TICKET_CHECKED_IN',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      const result = await cancelRegistration(
        context.getDb(),
        input.code,
        input.registrationId,
        context.person,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      await sendCancelledEmail(context, input, orThrow(result, errors))
    }),

  /**
   * The Registrations for the Org's Event with short code `code`, newest first,
   * a page at a time, only those whose Attendee or Buyer matches `search` when it
   * isn't blank, with `attendance` only the active seats checked in or not, and with
   * `unanswered` only the active seats without an answer to that question of the Event. With
   * `sessionId` it lists who has a place in that Session, and `attendance` is about them there. Only
   * owners and admins get the links to payments in Stripe.
   */
  listRegistrations: orgScopedWith({
    code,
    search: searchInput.optional(),
    attendance: z.enum(attendanceFilters).optional(),
    unanswered: questionId.optional(),
    sessionId: sessionId.optional(),
    ...pageByDate.shape,
  }).handler(({ context, input }) =>
    listRegistrationsOfEvent(
      context.getDb(),
      canManageEvents(context.role) ? context.payments : null,
      context.org.id,
      input.code,
      input,
    ),
  ),

  /**
   * How many active seats at the Org's Event with short code `code` are checked in, out of
   * all of them, whatever the attendee list's search, filter or page. Every Member reads it.
   */
  attendance: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const found = await attendanceOfEvent(context.getDb(), context.org.id, input.code)
    if (!found) throw new ORPCError('NOT_FOUND')
    return found
  }),

  /**
   * The name, email and answers of the ticket `registrationId`, a cancelled one too, with the
   * questions the Event asks. Every Member reads it.
   */
  ticketDetails: orgScopedWith({ code, registrationId: z.string() }).handler(
    async ({ context, input }) => {
      const { org, getDb } = context
      const found = await findTicketDetails(getDb(), org.id, input.code, input.registrationId)
      if (!found) throw new ORPCError('NOT_FOUND')
      return found
    },
  ),

  /**
   * Corrects the name and answers of the ticket `registrationId` of the Org's Event with short code
   * `code`, as an owner or admin, emailing nobody. `name` is only for a ticket that has one.
   */
  correctTicket: orgScopedWith({
    code,
    registrationId: z.string(),
    version,
    name: ticketAttendee.shape.name.optional(),
    answers: ticketAnswers,
  })
    .errors(
      errorsFor(
        'EVENT_CANCELLED',
        'EVENT_ENDED',
        'TICKET_CHECKED_IN',
        'REGISTRATION_NOT_ACTIVE',
        'REGISTRATION_CONFLICT',
        'ANSWERS_OUTDATED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await correctTicket(
        context.getDb(),
        context.org.id,
        input.code,
        input.registrationId,
        input.version,
        input,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /** The Sessions of an active ticket of the Org's Event, as `sessionChoices` has them. Every Member reads them. */
  attendeeSessions: orgScopedWith({ code, registrationId: z.string() }).handler(
    async ({ context, input }) => {
      const { org, getDb } = context
      const found = await findAttendeeSessions(getDb(), org.id, input.code, input.registrationId)
      if (!found) throw new ORPCError('NOT_FOUND')
      return found
    },
  ),

  /** Changes them as `changeSessions` does, as an owner or admin, emailing nobody. */
  changeAttendeeSessions: orgScopedWith({
    code,
    registrationId: z.string(),
    version,
    sessionIds: z.array(sessionId),
  })
    .errors(errorsFor(...changingSessionsErrors))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await changeAttendeeSessions(
        context.getDb(),
        context.org.id,
        input.code,
        input.registrationId,
        input.version,
        input.sessionIds,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      refuseSession(result, errors)
      return orThrow(result, errors)
    }),

  /**
   * Cancels a ticket of the Org's Event with short code `code`, and emails its holder unless
   * that is the organizer.
   */
  cancelAttendeeRegistration: orgScopedWith({ code, registrationId: z.string() })
    .errors(errorsFor('REGISTRATION_CLOSED', 'REGISTRATION_NOT_ACTIVE', 'TICKET_CHECKED_IN'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await cancelAttendeeRegistration(
        context.getDb(),
        context.org.id,
        input.code,
        input.registrationId,
        context.person,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      await sendCancelledEmail(context, input, orThrow(result, errors))
    }),

  /**
   * Checks in the seat `registrationId` of the Org's Event with short code `code`, as the
   * attendee list showed it at `version`. Every Member may; a seat admitted already answers
   * with its earlier time.
   */
  checkIn: orgScopedWith({
    code,
    registrationId: z.string(),
    version,
    sessionId: sessionId.optional(),
  })
    .errors(errorsFor(...checkInErrors, 'REGISTRATION_CONFLICT'))
    .handler(async ({ context, input, errors }) => {
      const result = await checkInAttendee(
        context.getDb(),
        context.org.id,
        input.code,
        input.registrationId,
        input.version,
        input.sessionId ?? null,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      if (!result.ok && result.reason === 'TICKET_NOT_FOR_TODAY') {
        throw errors.TICKET_NOT_FOR_TODAY({ message: notForTodayText(result) })
      }
      return orThrow(result, errors)
    }),

  /**
   * Checks in the seat whose QR code reads `token` at the Org's Event with short code `code`,
   * naming it for the door. Every Member may; a seat admitted already answers with its
   * earlier time, and any code that isn't one of the Event's current ones is refused alike.
   */
  checkInByCode: orgScopedWith({ code, token: z.string(), sessionId: sessionId.optional() })
    .errors(errorsFor(...checkInErrors, 'TICKET_CODE_UNKNOWN'))
    .handler(async ({ context, input, errors }) => {
      const result = await checkInByCode(
        context.getDb(),
        context.org.id,
        input.code,
        input.token,
        input.sessionId ?? null,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      if (!result.ok && result.reason === 'TICKET_NOT_FOR_TODAY') {
        throw errors.TICKET_NOT_FOR_TODAY({ message: notForTodayText(result) })
      }
      return orThrow(result, errors)
    }),

  /** Undoes the Check-in of the seat `registrationId`, as `checkIn` takes it; every Member may. */
  undoCheckIn: orgScopedWith({
    code,
    registrationId: z.string(),
    version,
    sessionId: sessionId.optional(),
  })
    .errors(errorsFor('REGISTRATION_NOT_ACTIVE', 'REGISTRATION_CONFLICT'))
    .handler(async ({ context, input, errors }) => {
      const result = await undoCheckIn(
        context.getDb(),
        context.org.id,
        input.code,
        input.registrationId,
        input.version,
        input.sessionId ?? null,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  listPersonal: authed
    .input(pageByDate.extend({ section: z.enum(['upcoming', 'collection', 'otherPast']) }))
    .handler(async ({ context, input }) => {
      const db = context.getDb()
      if (!input.cursor) await claimWaitingTickets({ ...context, db }, context.person)
      const { items, nextCursor } = await listRegisteredEvents(db, context.person.id, input)
      return { items: items.map((item) => withImageUrls(context, item, 'card')), nextCursor }
    }),

  /** Creates a Draft Event in the Org. */
  create: orgScopedWith({ event: eventFormInput }).handler(async ({ context, input }) => {
    if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
    const created = await createEvent(context.getDb(), context.org.id, input.event)
    return withImageUrls(context, created)
  }),

  /** Changes the Org's Event with short code `code`, and emails ticket holders and unpaid Buyers when its times or location changed. */
  update: orgScopedWith({ code, version, event: eventFormInput })
    .errors(
      errorsFor(
        'EVENT_CONFLICT',
        'EVENT_CANCELLED',
        'EVENT_ENDED',
        'CURRENCY_LOCKED',
        'EVENT_HAS_CHECK_INS',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await updateEvent(
        context.getDb(),
        context.org.id,
        input.code,
        input.version,
        input.event,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      const { event: updated, change, attendees, unpaid } = orThrow(result, errors)
      const shown = withImageUrls(context, updated)
      for (const [audience, recipients] of [
        ['holder', attendees],
        ['unpaid', unpaid],
      ] as const) {
        if (!recipients.length) continue
        await sendAfterCommit(
          `Event updated emails for Event ${input.code}`,
          null,
          async (emails) =>
            context.mailer.sendToEach(
              await emails.eventUpdatedEmail({
                audience,
                event: shown,
                org: context.org,
                change,
                baseUrl: context.baseUrl,
              }),
              recipients,
            ),
        )
      }
      return shown
    }),

  /**
   * Sets the image in `slot` of the Org's Event with short code `code` to `file`, or removes it
   * when null. Returns the image's URL and the Event's new version.
   */
  setImage: orgScopedWith({
    code,
    version,
    slot: z.enum(eventImageSlots),
    file: z.file().nullable(),
  })
    .errors(
      errorsFor(
        'IMAGE_TOO_LARGE',
        'IMAGE_UNSUPPORTED',
        'IMAGE_TOO_MANY_PIXELS',
        'EVENT_CONFLICT',
        'EVENT_CANCELLED',
        'EVENT_ENDED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await setEventImage(
        context.getDb(),
        context.imageStore,
        context.org.id,
        input.code,
        input.version,
        input.slot,
        input.file,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      const { key, version } = orThrow(result, errors)
      return { url: managedImageUrl(context, input.slot, key), version }
    }),

  /** Publishes the Org's Draft Event with short code `code`, or moves a Published one back to Draft. */
  changeStatus: orgScopedWith({ code, version, status: z.enum(statusTargets) })
    .errors(
      errorsFor('EVENT_CONFLICT', 'EVENT_HAS_REGISTRATIONS', 'EVENT_ENDED', 'PAYMENTS_NOT_ENABLED'),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await changeEventStatus(
        context.getDb(),
        context.payments,
        context.org.id,
        input.code,
        input.version,
        input.status,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return withImageUrls(context, orThrow(result, errors))
    }),

  /**
   * Cancels the Org's Published Event with short code `code`, first expiring its
   * open Checkouts, and emails each attendee it cancels, telling the holder of a
   * paid Registration that the organizer handles refunds.
   */
  cancel: orgScopedWith({ code, version })
    .errors(errorsFor('EVENT_CONFLICT', 'EVENT_STARTED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await cancelEvent(
        context.getDb(),
        context.payments,
        context.org.id,
        input.code,
        input.version,
        context.person.id,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      const { event: cancelled, attendees } = orThrow(result, errors)
      if (attendees.length) {
        await sendAfterCommit(
          `Event cancelled emails for Event ${input.code}`,
          null,
          async (emails) => {
            const sent = await Promise.all(
              [true, false].map(async (paid) => {
                const holders = attendees.filter((attendee) => attendee.paid === paid)
                if (!holders.length) return []
                const message = await emails.eventCancelledEmail({
                  event: cancelled,
                  org: context.org,
                  paid,
                })
                return (await context.mailer.sendToEach(message, holders)).failed
              }),
            )
            return { failed: sent.flat() }
          },
        )
      }
      return withImageUrls(context, cancelled)
    }),

  /** The Ticket Types of the Org's Event with short code `code`, first created first; an Event has a handful. */
  ticketTypes: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const listed = await listTicketTypes(context.getDb(), context.org.id, input.code)
    if (!listed) throw new ORPCError('NOT_FOUND')
    return listed
  }),

  /** Adds a Ticket Type to the Org's Event with short code `code`. */
  addTicketType: orgScopedWith({ code, ticketType: ticketTypeFormInput })
    .errors(errorsFor('PAYMENTS_NOT_ENABLED', 'EVENT_CONFLICT', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await addTicketType(
        context.getDb(),
        context.payments,
        context.org.id,
        input.code,
        input.ticketType,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /** Changes the Ticket Type `ticketTypeId` of the Org's Event with short code `code`. */
  updateTicketType: orgScopedWith({ code, ticketTypeId, version, ticketType: ticketTypeFormInput })
    .errors(
      errorsFor(
        'PAYMENTS_NOT_ENABLED',
        'TICKET_TYPE_CONFLICT',
        'EVENT_CONFLICT',
        'TICKET_TYPE_ADMISSION_FIXED',
        'CAPACITY_BELOW_REGISTERED',
        'EVENT_CANCELLED',
        'EVENT_ENDED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await updateTicketType(
        context.getDb(),
        context.payments,
        context.org.id,
        input.code,
        input.ticketTypeId,
        input.version,
        input.ticketType,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /** Deletes the Ticket Type `ticketTypeId` of the Org's Event with short code `code`. */
  deleteTicketType: orgScopedWith({ code, ticketTypeId })
    .errors(
      errorsFor(
        'TICKET_TYPE_HAS_REGISTRATIONS',
        'LAST_TICKET_TYPE',
        'TICKET_TYPE_HAS_PROMO_CODES',
        'EVENT_CANCELLED',
        'EVENT_ENDED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await deleteTicketType(
        context.getDb(),
        context.org.id,
        input.code,
        input.ticketTypeId,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      if (!result.ok && result.reason === 'TICKET_TYPE_HAS_PROMO_CODES') {
        const { length: count } = result.codes
        const codes = new Intl.ListFormat(getLocale()).format(result.codes)
        throw errors.TICKET_TYPE_HAS_PROMO_CODES({
          message: m.ticket_types_has_promo_codes({ count, codes }),
        })
      }
      orThrow(result, errors)
    }),

  /** The promo codes of the Org's Event with short code `code`, last created first, a page at a time. */
  promoCodes: orgScopedWith({ code, ...pageByDate.shape }).handler(async ({ context, input }) => {
    const listed = await listPromoCodes(context.getDb(), context.org.id, input.code, input)
    if (!listed) throw new ORPCError('NOT_FOUND')
    return listed
  }),

  /** Adds a promo code to the Org's Event with short code `code`. */
  addPromoCode: orgScopedWith({ code, promoCode: promoCodeFormInput })
    .errors(
      errorsFor('PROMO_CODE_TAKEN', 'TICKET_TYPE_NOT_ON_EVENT', 'EVENT_CANCELLED', 'EVENT_ENDED'),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const { org, getDb } = context
      const result = await addPromoCode(getDb(), org.id, input.code, input.promoCode)
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /** Changes the promo code `promoCodeId` of the Org's Event with short code `code`. */
  updatePromoCode: orgScopedWith({ code, promoCodeId, version, promoCode: promoCodeFormEdit })
    .errors(
      errorsFor(
        'PROMO_CODE_CONFLICT',
        'PROMO_CODE_TEXT_FIXED',
        'PROMO_CODE_TAKEN',
        'PROMO_CODE_LIMIT_BELOW_USED',
        'TICKET_TYPE_NOT_ON_EVENT',
        'EVENT_CANCELLED',
        'EVENT_ENDED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await updatePromoCode(
        context.getDb(),
        context.org.id,
        input.code,
        input.promoCodeId,
        input.version,
        input.promoCode,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      if (!result.ok && result.reason === 'PROMO_CODE_LIMIT_BELOW_USED') {
        throw errors.PROMO_CODE_LIMIT_BELOW_USED({
          message: m.promo_codes_limit_below_used({ count: result.usedCount }),
        })
      }
      return orThrow(result, errors)
    }),

  /** Turns the promo code `promoCodeId` of the Org's Event with short code `code` on or off. */
  turnPromoCode: orgScopedWith({ code, promoCodeId, on: z.boolean() })
    .errors(errorsFor('EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const { org, getDb } = context
      const result = await turnPromoCode(getDb(), org.id, input.code, input.promoCodeId, input.on)
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /** Deletes the promo code `promoCodeId` of the Org's Event with short code `code`. */
  deletePromoCode: orgScopedWith({ code, promoCodeId, version })
    .errors(
      errorsFor(
        'PROMO_CODE_CONFLICT',
        'PROMO_CODE_HAS_REGISTRATIONS',
        'EVENT_CANCELLED',
        'EVENT_ENDED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await deletePromoCode(
        context.getDb(),
        context.org.id,
        input.code,
        input.promoCodeId,
        input.version,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      orThrow(result, errors)
    }),

  /** The questions the Org's Event with short code `code` asks, in order; an Event has at most 20. */
  questions: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const listed = await listQuestions(context.getDb(), context.org.id, input.code)
    if (!listed) throw new ORPCError('NOT_FOUND')
    return listed
  }),

  answerCounts: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const counted = await countAnswers(context.getDb(), context.org.id, input.code)
    if (!counted) throw new ORPCError('NOT_FOUND')
    return counted
  }),

  /** Adds the ready-made question `preset` to the Org's Event with short code `code`. */
  addPresetQuestion: orgScopedWith({ code, preset: z.enum(questionPresets) })
    .errors(errorsFor('QUESTION_LIMIT', 'QUESTION_ALREADY_ADDED', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const { org, getDb } = context
      const result = await addPresetQuestion(getDb(), org.id, input.code, input.preset)
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /** Adds a question of the organizer's own to the Org's Event with short code `code`. */
  addQuestion: orgScopedWith({ code, question: questionInput })
    .errors(errorsFor('QUESTION_LIMIT', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await addQuestion(context.getDb(), context.org.id, input.code, input.question)
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /**
   * Changes the question `questionId` of the Org's Event with short code `code`, keeping its
   * answers. Answered, it keeps its type and the choices that were picked.
   */
  updateQuestion: orgScopedWith({ code, questionId, version, question: questionEdit })
    .errors({
      ...errorsFor('QUESTION_CONFLICT', 'QUESTION_ANSWERED', 'EVENT_CANCELLED', 'EVENT_ENDED'),
      QUESTION_CHOICE_PICKED: {
        ...businessErrors.QUESTION_CHOICE_PICKED,
        data: z.object({ choiceId: z.string() }),
      },
    })
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await updateQuestion(
        context.getDb(),
        context.org.id,
        input.code,
        input.questionId,
        input.version,
        input.question,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      if (!result.ok && result.reason === 'QUESTION_CHOICE_PICKED') {
        const { id: choiceId, label } = result.choice
        throw errors.QUESTION_CHOICE_PICKED({
          message: m.questions_choice_picked({ label }),
          data: { choiceId },
        })
      }
      return orThrow(result, errors)
    }),

  /** Puts the questions of the Org's Event with short code `code` in the order of `questionIds`. */
  reorderQuestions: orgScopedWith({ code, questionIds: z.array(questionId) })
    .errors(errorsFor('QUESTIONS_CHANGED', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const { org, getDb } = context
      const result = await reorderQuestions(getDb(), org.id, input.code, input.questionIds)
      if (!result) throw new ORPCError('NOT_FOUND')
      orThrow(result, errors)
    }),

  /** Deletes the question `questionId` of the Org's Event with short code `code`, and its answers. */
  removeQuestion: orgScopedWith({ code, questionId, version })
    .errors(errorsFor('QUESTION_CONFLICT', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await removeQuestion(
        context.getDb(),
        context.org.id,
        input.code,
        input.questionId,
        input.version,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      orThrow(result, errors)
    }),

  /** The Performers of the Org's Event with short code `code`, in the order its public page lists them. */
  performers: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const listed = await listPerformers(context.getDb(), context.org.id, input.code)
    if (!listed) throw new ORPCError('NOT_FOUND')
    return listed.map((performer) => withPhotoUrl(context, performer))
  }),

  /** Adds a Performer at the end of the list of the Org's Event with short code `code`. */
  addPerformer: orgScopedWith({ code, performer: performerInput })
    .errors(errorsFor('EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await addPerformer(
        context.getDb(),
        context.org.id,
        input.code,
        input.performer,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return withPhotoUrl(context, orThrow(result, errors))
    }),

  /** The Org's Performers named like `search` who aren't on its Event with short code `code` yet. */
  performerMatches: orgScopedWith({ code, search: searchInput, ...pageByName.shape }).handler(
    async ({ context, input }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const { org, getDb } = context
      const found = await findPerformerMatches(getDb(), org.id, input.code, input.search, input)
      if (!found) throw new ORPCError('NOT_FOUND')
      return {
        items: found.items.map((performer) => withPhotoUrl(context, performer)),
        nextCursor: found.nextCursor,
      }
    },
  ),

  /** Adds a copy of the Performer `performerId` of another of the Org's Events to the one with `code`. */
  copyPerformer: orgScopedWith({ code, performerId })
    .errors(errorsFor('PERFORMER_ALREADY_ADDED', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await copyPerformer(
        context.getDb(),
        context.imageStore,
        context.org.id,
        input.code,
        input.performerId,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return withPhotoUrl(context, orThrow(result, errors))
    }),

  /** Changes the Performer `performerId` of the Org's Event with short code `code`. */
  updatePerformer: orgScopedWith({ code, performerId, version, performer: performerInput })
    .errors(errorsFor('PERFORMER_CONFLICT', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await updatePerformer(
        context.getDb(),
        context.org.id,
        input.code,
        input.performerId,
        input.version,
        input.performer,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return withPhotoUrl(context, orThrow(result, errors))
    }),

  /**
   * Sets the photo of the Performer `performerId` of the Org's Event with short code `code` to
   * `file`, or removes it when null. Returns the photo's URL and the Performer's new version.
   */
  setPerformerPhoto: orgScopedWith({ code, performerId, version, file: z.file().nullable() })
    .errors(
      errorsFor(
        'IMAGE_TOO_LARGE',
        'IMAGE_UNSUPPORTED',
        'IMAGE_TOO_MANY_PIXELS',
        'PERFORMER_CONFLICT',
        'EVENT_CANCELLED',
        'EVENT_ENDED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await setPerformerPhoto(
        context.getDb(),
        context.imageStore,
        context.org.id,
        input.code,
        input.performerId,
        input.version,
        input.file,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      const { photoUrl, version } = withPhotoUrl(context, orThrow(result, errors))
      return { photoUrl, version }
    }),

  /** Puts the Performers of the Org's Event with short code `code` in the order of `performerIds`. */
  reorderPerformers: orgScopedWith({ code, performerIds: z.array(performerId) })
    .errors(errorsFor('PERFORMERS_CHANGED', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const { org, getDb } = context
      const result = await reorderPerformers(getDb(), org.id, input.code, input.performerIds)
      if (!result) throw new ORPCError('NOT_FOUND')
      orThrow(result, errors)
    }),

  /** Removes the Performer `performerId` from the Org's Event with short code `code`, and their photo. */
  removePerformer: orgScopedWith({ code, performerId, version })
    .errors(errorsFor('PERFORMER_CONFLICT', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await removePerformer(
        context.getDb(),
        context.imageStore,
        context.org.id,
        input.code,
        input.performerId,
        input.version,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      orThrow(result, errors)
    }),

  /**
   * The Sessions of the Org's Event with short code `code`, in agenda order, for its Members even
   * while the agenda is hidden.
   */
  sessions: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const listed = await listSessions(context.getDb(), context.org.id, input.code)
    if (!listed) throw new ORPCError('NOT_FOUND')
    return listed
  }),

  /** Shows the agenda of the Org's Event with short code `code` to visitors, or hides it. */
  setAgendaShown: orgScopedWith({ code, version, shown: z.boolean() })
    .errors(errorsFor('EVENT_CANCELLED', 'EVENT_ENDED', 'EVENT_CONFLICT'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await setAgendaShown(
        context.getDb(),
        context.org.id,
        input.code,
        input.version,
        input.shown,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return withImageUrls(context, orThrow(result, errors))
    }),

  /**
   * Closes the details of the tickets for the Org's Event with short code `code` to their Buyers
   * and Attendees `daysBefore` days before it starts, or with null when it ends.
   */
  setDetailsClose: orgScopedWith({ code, version, daysBefore: detailsCloseDays })
    .errors(errorsFor('EVENT_CANCELLED', 'EVENT_ENDED', 'EVENT_CONFLICT'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await setDetailsClose(
        context.getDb(),
        context.org.id,
        input.code,
        input.version,
        input.daysBefore,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      return withImageUrls(context, orThrow(result, errors))
    }),

  /** Adds a Session with its Performers to the agenda of the Org's Event with short code `code`. */
  addSession: orgScopedWith({ code, session: sessionInput })
    .errors(errorsFor('PERFORMER_NOT_ON_EVENT', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await addSession(context.getDb(), context.org.id, input.code, input.session)
      if (!result) throw new ORPCError('NOT_FOUND')
      return orThrow(result, errors)
    }),

  /**
   * Changes the Session `sessionId` of the Org's Event with short code `code`, its Performers
   * included. A new day or time is emailed to those who chose it, unless `emailHolders` is off.
   */
  updateSession: orgScopedWith({
    code,
    sessionId,
    version,
    session: sessionInput,
    emailHolders: z.boolean().default(true),
  })
    .errors(
      errorsFor(
        'SESSION_CONFLICT',
        'SESSION_LIMIT_BELOW_CHOSEN',
        'PERFORMER_NOT_ON_EVENT',
        'EVENT_CANCELLED',
        'EVENT_ENDED',
      ),
    )
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await updateSession(
        context.getDb(),
        context.org.id,
        input.code,
        input.sessionId,
        input.version,
        input.session,
        input.emailHolders,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      if (!result.ok && result.reason === 'SESSION_LIMIT_BELOW_CHOSEN') {
        const { chosenCount: count } = result
        throw errors.SESSION_LIMIT_BELOW_CHOSEN({ message: m.agenda_limit_below_chosen({ count }) })
      }
      const { session, moved } = orThrow(result, errors)
      if (moved?.attendees.length) {
        const { attendees, ...news } = moved
        const { baseUrl, org } = context
        await sendAfterCommit(
          `Session moved emails for Event ${input.code}`,
          null,
          async (emails) =>
            context.mailer.sendToEach(
              await emails.sessionMovedEmail({ ...news, org, baseUrl }),
              attendees,
            ),
        )
      }
      return session
    }),

  /**
   * Deletes the Session `sessionId` from the agenda of the Org's Event with short code `code`, with
   * its places, and emails those who chose it.
   */
  deleteSession: orgScopedWith({ code, sessionId, version })
    .errors(errorsFor('SESSION_CONFLICT', 'EVENT_CANCELLED', 'EVENT_ENDED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await deleteSession(
        context.getDb(),
        context.org.id,
        input.code,
        input.sessionId,
        input.version,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      const deleted = orThrow(result, errors)
      if (!deleted) return
      const { choosers, others, ...news } = deleted
      const { baseUrl, org } = context
      for (const [canChoose, recipients] of [
        [true, choosers],
        [false, others],
      ] as const) {
        if (!recipients.length) continue
        await sendAfterCommit(
          `Session deleted emails for Event ${input.code}`,
          null,
          async (emails) =>
            context.mailer.sendToEach(
              await emails.sessionDeletedEmail({ ...news, canChoose, org, baseUrl }),
              recipients,
            ),
        )
      }
    }),
}

/** Tells the holder of a cancelled ticket, when someone else cancelled it. */
async function sendCancelledEmail(
  context: { mailer: Mailer; baseUrl: string },
  { code, registrationId }: { code: string; registrationId: string },
  cancelled: CancelledRegistration | null,
) {
  if (!cancelled) return
  await sendAfterCommit(
    `Registration cancelled email for Event ${code}`,
    registrationId,
    async (emails) => {
      await context.mailer.send(
        await emails.registrationCancelledEmail({ ...cancelled, baseUrl: context.baseUrl }),
      )
    },
  )
}

const sessionRefusals = {
  SESSION_FULL: m.sessions_full_named,
  SESSION_STARTED: m.sessions_started_named,
  SESSION_CHECKED_IN: m.sessions_checked_in_named,
}

/** Throws the refusal that names a Session or says how many to pick, if `result` is one. */
function refuseSession(
  result: NonNullable<Awaited<ReturnType<typeof changeSessions>>>,
  errors: Record<
    keyof typeof sessionRefusals | 'SESSION_COUNT_WRONG',
    (options: { message: string }) => Error
  >,
) {
  if (result.ok) return
  if (result.reason === 'SESSION_COUNT_WRONG')
    throw errors.SESSION_COUNT_WRONG({ message: m.sessions_count_wrong(result) })
  if (!('session' in result)) return
  const { reason, session } = result
  throw errors[reason]({ message: sessionRefusals[reason]({ session }) })
}

function notForTodayText({ dates }: { dates: string[] }) {
  return dates.length
    ? m.attendees_not_for_today({ dates: dateList(dates) })
    : m.attendees_not_for_today_no_sessions()
}

const orderedSessionRefusals = {
  SESSION_FULL: m.sessions_full_named,
  SESSION_STARTED: m.registration_session_started,
  SESSION_MOVED: m.registration_session_moved,
}

const ticketRefusals = {
  ATTENDEE_REQUIRED: m.registration_ticket_required,
  GUEST_EMAIL_LIMIT: m.registration_ticket_guest_email_limit,
  SESSION_NOT_OFFERED: m.registration_session_not_offered,
}

/** A paid registration's Checkout to pay on; a free one is done, and its email sent. */
async function answerRegistration(
  context: ORPCContext,
  code: string,
  result: Awaited<ReturnType<typeof registerForEvent>>,
  errors: ORPCErrorConstructorMap<typeof registeringErrors>,
) {
  if (!result) throw new ORPCError('NOT_FOUND')
  if (!result.ok && result.reason === 'SOLD_OUT') {
    throw errors.SOLD_OUT({ message: m.registration_places_left(result) })
  }
  if (!result.ok && result.reason === 'TICKET_SALES_NOT_STARTED') {
    throw errors.TICKET_SALES_NOT_STARTED({ message: salesNotStartedText(result) })
  }
  if (!result.ok && result.reason === 'TICKET_SALES_ENDED') {
    throw errors.TICKET_SALES_ENDED({ message: m.registration_sales_ended_for(result) })
  }
  if (!result.ok && result.reason === 'PROMO_CODE_USED_UP') {
    const { code, remaining } = result
    throw errors.PROMO_CODE_USED_UP({
      message: remaining
        ? m.registration_promo_code_left({ count: remaining, code })
        : m.registration_promo_code_used_up({ code }),
    })
  }
  if (!result.ok && result.reason === 'PROMO_CODE_ENDED') {
    throw errors.PROMO_CODE_ENDED({ message: m.registration_promo_code_ended(result) })
  }
  if (!result.ok && result.reason === 'PROMO_CODE_NOT_STARTED') {
    throw errors.PROMO_CODE_NOT_STARTED({ message: promoCodeStarts(result, result.timeZone) })
  }
  if (!result.ok && result.reason === 'ANSWER_REQUIRED') {
    const { ticket, question } = result
    throw errors.ANSWER_REQUIRED({
      message: m.registration_ticket_answer_required({ ticket, question: question.label }),
      data: { ticket, questionId: question.id },
    })
  }
  if (!result.ok && result.reason === 'AGENDA_HIDDEN') {
    throw errors.AGENDA_HIDDEN({ message: m.registration_agenda_hidden() })
  }
  if (!result.ok && 'session' in result) {
    const { reason, session, ticket } = result
    throw errors[reason]({
      message: orderedSessionRefusals[reason]({ session }),
      data: { ticket },
    })
  }
  if (!result.ok && result.reason === 'SESSION_COUNT_WRONG') {
    const { count, ticket } = result
    throw errors.SESSION_COUNT_WRONG({
      message: m.registration_session_count({ count, ticket }),
      data: { ticket },
    })
  }
  if (!result.ok && 'ticket' in result) {
    const { reason, ticket } = result
    throw errors[reason]({ message: ticketRefusals[reason]({ ticket }), data: { ticket } })
  }
  const registered = orThrow(result, errors)
  if (registered.checkoutUrl !== null) return { checkoutUrl: registered.checkoutUrl }
  await sendOrderEmails(
    { ...context, db: context.getDb() },
    `Registration email for Event ${code}`,
    registered,
  )
  return { checkoutUrl: null }
}
