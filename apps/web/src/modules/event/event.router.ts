import { ORPCError } from '@orpc/server'
import {
  cancelAttendeeRegistration,
  cancelEvent,
  cancelRegistration,
  changeEventStatus,
  createEvent,
  type EmailMessage,
  findEvent,
  findOrgMembership,
  findPublishedEvent,
  findRegistration,
  listEventsOfOrg,
  listRegisteredEvents,
  listRegistrationsOfEvent,
  type Mailer,
  pageInput,
  registerForEvent,
  statusTargets,
  updateEvent,
} from '@venuta/core'
import { z } from 'zod'
import { canManageEvents } from '#/auth/roles'
import { errorsFor, orThrow } from '#/lib/business-errors'
import { eventFormInput } from '#/modules/event/event-input'
import type * as registrationEmails from '#/modules/event/registration-email.server'
import { authed, orgScopedWith, pub } from '#/orpc/procedures'

const code = z.string()
/** The Event's `version` the change was made from; an outdated one is refused. */
const version = z.number().int().nonnegative()

/**
 * Sends the emails `build` makes after the write committed, so a failure is
 * logged as `what` rather than undoing the write.
 */
async function sendAfterCommit(
  mailer: Mailer,
  what: string,
  build: (emails: typeof registrationEmails) => Promise<EmailMessage | EmailMessage[]>,
): Promise<void> {
  try {
    // Loaded here so a Worker cold start for any other procedure skips React Email
    // (the chunk is ~318 KB, ~15 ms to evaluate in Node).
    const emails = await import('#/modules/event/registration-email.server')
    const built = await build(emails)
    await Promise.all([built].flat().map((message) => mailer.send(message)))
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
   * a signed-in Person; only a Member of its Org or a registered attendee gets the join link.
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
      },
    }
  }),

  /** Registers the signed-in Person for the Published Event with short code `code`, and emails them. */
  register: authed
    .input(z.object({ code }))
    .errors(errorsFor('REGISTRATION_CLOSED', 'SOLD_OUT', 'ALREADY_REGISTERED'))
    .handler(async ({ context, input, errors }) => {
      const result = await registerForEvent(context.getDb(), input.code, context.person.id)
      if (!result) throw new ORPCError('NOT_FOUND')
      const registered = orThrow(result, errors)
      await sendAfterCommit(
        context.mailer,
        `Registration email for Event ${input.code}`,
        (emails) =>
          emails.registrationEmail({
            to: context.person.email,
            event: registered,
            baseUrl: context.baseUrl,
          }),
      )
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
        context.mailer,
        `Registration cancelled email for Event ${input.code}`,
        (emails) =>
          emails.registrationCancelledEmail({
            to: cancelled.email,
            event: cancelled.event,
            baseUrl: context.baseUrl,
          }),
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

  /** Changes the Org's Event with short code `code`. */
  update: orgScopedWith({ code, version, event: eventFormInput })
    .errors(errorsFor('EVENT_CONFLICT'))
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
      return orThrow(result, errors)
    }),

  /** Publishes the Org's Draft Event with short code `code`, or moves a Published one back to Draft. */
  changeStatus: orgScopedWith({ code, version, status: z.enum(statusTargets) })
    .errors(errorsFor('EVENT_CONFLICT', 'EVENT_HAS_REGISTRATIONS'))
    .handler(async ({ context, input, errors }) => {
      if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
      const result = await changeEventStatus(
        context.getDb(),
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
      const { event: cancelled, cancelledEmails } = orThrow(result, errors)
      if (cancelledEmails.length) {
        await sendAfterCommit(
          context.mailer,
          `Event cancelled emails for Event ${input.code}`,
          (emails) =>
            emails.eventCancelledEmails({
              to: cancelledEmails,
              event: cancelled,
              baseUrl: context.baseUrl,
            }),
        )
      }
      return cancelled
    }),
}
