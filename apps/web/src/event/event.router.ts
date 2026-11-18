import { ORPCError } from '@orpc/server'
import { createEvent, findEvent, listEventsOfOrg, pageInput, updateEvent } from '@venuta/core'
import { z } from 'zod'
import { eventFormInput } from '#/event/event-input'
import { canManageEvents } from '#/organization/org-roles'
import { orgScopedWith } from '#/orpc/procedures'

const code = z.string()

/** An Org's Events: every Member reads them, owners and admins create and change them. */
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

  /** Creates a Draft Event in the Org. */
  create: orgScopedWith({ event: eventFormInput }).handler(({ context, input }) => {
    if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
    return createEvent(context.getDb(), context.org.id, input.event)
  }),

  /** Changes the Org's Event with short code `code`. */
  update: orgScopedWith({ code, event: eventFormInput }).handler(async ({ context, input }) => {
    if (!canManageEvents(context.role)) throw new ORPCError('FORBIDDEN')
    const updated = await updateEvent(context.getDb(), context.org.id, input.code, input.event)
    if (!updated) throw new ORPCError('NOT_FOUND')
    return updated
  }),
}
