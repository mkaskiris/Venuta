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

/** An Event that hasn't started, for the arrangements that don't care which. */
export const summit: EventFormInput = {
  title: 'Tech Summit',
  description: 'Talks and workshops.',
  startsAt: '2099-05-20T09:00',
  endsAt: '2099-05-20T17:00',
  timeZone: 'Europe/Athens',
  location: { kind: 'in_person', venueName: 'Megaron', address: 'Vasilissis Sofias, Athens' },
  capacity: null,
}

/** An Org with one Event, `summit` unless `input` says otherwise, Published unless `draft`. */
export async function orgWithPublishedEvent(
  input: Partial<EventFormInput> = {},
  { draft = false } = {},
) {
  const org = await orgWithEvent({ ...summit, ...input })
  const { created } = org
  const current = draft ? created : await publish(org.owner, org.slug, created)
  return { ...org, code: created.shortCode, id: created.id, eventSlug: created.slug, current }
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

export type PublishedOrg = Awaited<ReturnType<typeof orgWithPublishedEvent>>

/** The Org's Event's version now, for a change that isn't about an outdated copy. */
export async function versionOf(org: { owner: ORPCContext; slug: string; code: string }) {
  const found = await call(event.get, { orgSlug: org.slug, code: org.code }, { context: org.owner })
  return found.version
}

/** Cancels the Org's Event from `version`. */
export function cancelEvent(
  context: ORPCContext,
  org: { slug: string; code: string },
  version: number,
) {
  return call(event.cancel, { orgSlug: org.slug, code: org.code, version }, { context })
}

/** Times that have passed. No procedure accepts them as an end, so arrange them with `moveEvent`. */
export const past = {
  startsAt: new Date('2020-05-20T06:00:00Z'),
  endsAt: new Date('2020-05-20T14:00:00Z'),
}

/** Moves the Event's times, as no procedure may: into the past, or on a Published Event with Registrations. */
export function moveEvent(
  context: ORPCContext,
  eventId: string,
  times: { startsAt: Date; endsAt: Date },
) {
  return context.getDb().update(schema.event).set(times).where(eq(schema.event.id, eventId))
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
