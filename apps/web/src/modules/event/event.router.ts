import { ORPCError } from '@orpc/server'
import {
  changeEventStatus,
  createEvent,
  findEvent,
  findOrgMembership,
  findPublishedEvent,
  listEventsOfOrg,
  pageInput,
  statusTargets,
  updateEvent,
} from '@venuta/core'
import { z } from 'zod'
import { canManageEvents } from '#/auth/roles'
import { errorsFor, orThrow } from '#/lib/business-errors'
import { eventFormInput } from '#/modules/event/event-input'
import { orgScopedWith, pub } from '#/orpc/procedures'

const code = z.string()
/** The Event's `version` the change was made from; an outdated one is refused. */
const version = z.number().int().nonnegative()

/**
 * An Org's Events: every Member reads them, owners and admins create and change
 * them. A Published Event is also public.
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
   * The Published Event with short code `code`, for anyone. `member` is set
   * only for a Member of its Org, and only it carries the join link.
   */
  getPublished: pub.input(z.object({ code })).handler(async ({ context, input }) => {
    const db = context.getDb()
    const published = await findPublishedEvent(db, input.code)
    if (!published) throw new ORPCError('NOT_FOUND')
    const membership =
      context.person && (await findOrgMembership(db, published.org.slug, context.person.id))
    if (!membership) return { event: published, member: null }
    const managed = await findEvent(db, membership.org.id, input.code)
    const joinLink = managed?.location.kind === 'online' ? managed.location.url : null
    return { event: published, member: { joinLink } }
  }),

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
    .errors(errorsFor('EVENT_CONFLICT'))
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
}
