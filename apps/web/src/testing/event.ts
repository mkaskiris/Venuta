import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { event } from '#/modules/event/event.router'
import type { EventFormInput } from '#/modules/event/event-input'
import type { ORPCContext } from '#/orpc/procedures'
import { ownedOrg } from './auth'

/** An Org with one Draft Event, created by its owner. */
export async function orgWithEvent(input: EventFormInput) {
  const org = await ownedOrg()
  const created = await call(
    event.create,
    { orgSlug: org.slug, event: input },
    { context: org.owner },
  )
  return { ...org, created }
}

/** Publishes the Event from `version`, as an arrangement rather than the call under test. */
export function publish(
  context: ORPCContext,
  orgSlug: string,
  { shortCode, version }: { shortCode: string; version: number },
) {
  return call(
    event.changeStatus,
    { orgSlug, code: shortCode, version, status: 'published' },
    { context },
  )
}

/** The Event's Ticket Types, first created first. */
export function ticketTypesOf(context: ORPCContext, eventId: string) {
  return context
    .getDb()
    .select()
    .from(schema.ticketType)
    .where(eq(schema.ticketType.eventId, eventId))
    .orderBy(schema.ticketType.createdAt, schema.ticketType.id)
}
