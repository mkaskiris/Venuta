import { ORPCError } from '@orpc/server'
import {
  addTicketType,
  cancelAttendeeRegistration,
  cancelEvent,
  cancelRegistration,
  changeEventStatus,
  createEvent,
  deleteTicketType,
  findEvent,
  findOrgMembership,
  findPublishedEvent,
  findRegistration,
  listEventsOfOrg,
  listRegisteredEvents,
  listRegistrationsOfEvent,
  listTicketTypes,
  pageInput,
  type Recipient,
  registerForEvent,
  statusTargets,
  ticketTypeInput,
  updateEvent,
  updateTicketType,
} from '@venuta/core'
import { z } from 'zod'
import { canManageEvents } from '#/auth/roles'
import { errorsFor, orThrow } from '#/lib/business-errors'
import { eventFormInput } from '#/modules/event/event-input'
import type * as registrationEmails from '#/modules/event/registration-email.server'
import { authed, orgScopedWith, pub } from '#/orpc/procedures'

const code = z.string()
/** The `version` of the Event or Ticket Type the change was made from; an outdated one is refused. */
const version = z.number().int().nonnegative()
const ticketTypeId = z.string()

/**
 * Runs `deliver` after the write committed, so a failure is logged as `what`
 * rather than undoing the write. Failed recipients are logged by id, never address.
 */
async function sendAfterCommit(
  what: string,
  deliver: (emails: typeof registrationEmails) => Promise<{ failed: Recipient[] } | undefined>,
): Promise<void> {
  try {
    // Loaded here so a Worker cold start for any other procedure skips React Email
    // (the chunk is ~318 KB, ~15 ms to evaluate in Node).
    const emails = await import('#/modules/event/registration-email.server')
    const failed = (await deliver(emails))?.failed ?? []
    if (failed.length) {
      console.error(
        `${what} failed for ${failed.length} recipients`,
        failed.map((recipient) => recipient.id),
      )
    }
  } catch (error) {
    console.error(`${what} failed`, error)
  }
}

/**
 * An Org's Events: every Member reads them, owners and admins create and change
 * them. A Published Event is also public, and any signed-in Person registers for it.
 */
export const event = {
  /** The Org's Events, latest start first, a page at a time. */
  listOfOrg: orgScopedWith(pageInput.shape).handler(({ context, input }) =>
    listEventsOfOrg(context.getDb(), context.org.id, input),
  ),

  /** The Org's Event with short code `code`. */
  get: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const found = await findEvent(context.getDb(), context.org.id, input.code)
    if (!found) throw new ORPCError('NOT_FOUND')
    return found
  }),

  /**
   * The Published Event with short code `code`, for anyone. `viewer` is set for
   * a signed-in Person; only a Member of its Org or a registered attendee gets the join link,
   * and only a registered attendee the Org's support email.
   */
  getPublished: pub.input(z.object({ code })).handler(async ({ context, input }) => {
    const db = context.getDb()
    const published = await findPublishedEvent(db, input.code)
    if (!published) throw new ORPCError('NOT_FOUND')
    if (!context.person) return { event: published, viewer: null }
    const [membership, registration] = await Promise.all([
      findOrgMembership(db, published.org.slug, context.person.id),
      findRegistration(db, input.code, context.person.id),
    ])
    const managed = membership && (await findEvent(db, membership.org.id, input.code))
    const memberJoinLink = managed?.location.kind === 'online' ? managed.location.url : null
    return {
      event: published,
      viewer: {
        member: Boolean(membership),
        registered: Boolean(registration),
        joinLink: memberJoinLink ?? registration?.joinLink ?? null,
        supportEmail: registration?.supportEmail ?? null,
      },
    }
  }),

  /**
   * Registers the signed-in Person for the Published Event with short code
   * `code` on its free Ticket Type `ticketTypeId`, and emails them.
   */
  register: authed
    .input(z.object({ code, ticketTypeId }))
    .errors(
      errorsFor('REGISTRATION_CLOSED', 'SOLD_OUT', 'ALREADY_REGISTERED', 'TICKET_TYPE_NOT_FREE'),
    )
    .handler(async ({ context, input, errors }) => {
      const result = await registerForEvent(
        context.getDb(),
        input.code,
        input.ticketTypeId,
        context.person.id,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      const registered = orThrow(result, errors)
      await sendAfterCommit(`Registration email for Event ${input.code}`, async (emails) => {
        await context.mailer.send(
          await emails.registrationEmail({
            to: context.person.email,
            event: registered,
            baseUrl: context.baseUrl,
          }),
        )
      })
    }),

  /** Cancels the signed-in Person's Registration for the Event with short code `code`. */
  cancelRegistration: authed
    .input(z.object({ code }))
    .errors(errorsFor('REGISTRATION_CLOSED'))
    .handler(async ({ context, input, errors }) => {
      const result = await cancelRegistration(context.getDb(), input.code, context.person.id)
      if (!result) throw new ORPCError('NOT_FOUND')
      orThrow(result, errors)
    }),

  /** The Registrations for the Org's Event with short code `code`, newest first, a page at a time. */
  listRegistrations: orgScopedWith({ code, ...pageInput.shape }).handler(({ context, input }) =>
    listRegistrationsOfEvent(context.getDb(), context.org.id, input.code, input),
  ),

  /** Cancels an attendee's Registration for the Org's Event with short code `code`, and emails them. */
  cancelAttendeeRegistration: orgScopedWith({ code, registrationId: z.string() })
    .errors(errorsFor('REGISTRATION_CLOSED', 'REGISTRATION_NOT_ACTIVE'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await cancelAttendeeRegistration(
        context.getDb(),
        context.org.id,
        input.code,
        input.registrationId,
        context.person.id,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      const cancelled = orThrow(result, errors)
      await sendAfterCommit(
        `Registration cancelled email for Event ${input.code}`,
        async (emails) => {
          await context.mailer.send(
            await emails.registrationCancelledEmail({
              to: cancelled.email,
              event: cancelled.event,
              baseUrl: context.baseUrl,
            }),
          )
        },
      )
    }),

  /** The Events the signed-in Person is registered for that haven't ended, soonest first. */
  listMine: authed.handler(({ context }) =>
    listRegisteredEvents(context.getDb(), context.person.id),
  ),

  /** Creates a Draft Event in the Org. */
  create: orgScopedWith({ event: eventFormInput }).handler(({ context, input }) => {
    if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
    return createEvent(context.getDb(), context.org.id, input.event)
  }),

  /** Changes the Org's Event with short code `code`, and emails its attendees when its times or location changed. */
  update: orgScopedWith({ code, version, event: eventFormInput })
    .errors(errorsFor('EVENT_CONFLICT', 'EVENT_CANCELLED', 'EVENT_ENDED', 'CURRENCY_LOCKED'))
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
      const { event: updated, change, attendees } = orThrow(result, errors)
      if (attendees.length) {
        await sendAfterCommit(`Event updated emails for Event ${input.code}`, async (emails) =>
          context.mailer.sendToEach(
            await emails.eventUpdatedEmail({ event: updated, change, baseUrl: context.baseUrl }),
            attendees,
          ),
        )
      }
      return updated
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
      return orThrow(result, errors)
    }),

  /** Cancels the Org's Published Event with short code `code`, and emails each attendee it cancels. */
  cancel: orgScopedWith({ code, version })
    .errors(errorsFor('EVENT_CONFLICT', 'EVENT_STARTED'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await cancelEvent(
        context.getDb(),
        context.org.id,
        input.code,
        input.version,
        context.person.id,
      )
      if (!result) throw new ORPCError('NOT_FOUND')
      const { event: cancelled, attendees } = orThrow(result, errors)
      if (attendees.length) {
        await sendAfterCommit(`Event cancelled emails for Event ${input.code}`, async (emails) =>
          context.mailer.sendToEach(
            await emails.eventCancelledEmail({ event: cancelled, baseUrl: context.baseUrl }),
            attendees,
          ),
        )
      }
      return cancelled
    }),

  /** The Ticket Types of the Org's Event with short code `code`, first created first; an Event has a handful. */
  ticketTypes: orgScopedWith({ code }).handler(async ({ context, input }) => {
    const listed = await listTicketTypes(context.getDb(), context.org.id, input.code)
    if (!listed) throw new ORPCError('NOT_FOUND')
    return listed
  }),

  /** Adds a Ticket Type to the Org's Event with short code `code`. */
  addTicketType: orgScopedWith({ code, ticketType: ticketTypeInput })
    .errors(errorsFor('PAYMENTS_NOT_ENABLED', 'EVENT_CANCELLED', 'EVENT_ENDED'))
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
  updateTicketType: orgScopedWith({ code, ticketTypeId, version, ticketType: ticketTypeInput })
    .errors(
      errorsFor(
        'PAYMENTS_NOT_ENABLED',
        'TICKET_TYPE_CONFLICT',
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
      orThrow(result, errors)
    }),
}
