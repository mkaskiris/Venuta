import { call, type InferRouterInputs } from '@orpc/server'
import type { OrderTickets, QuestionInput, QuestionPreset } from '@venuta/core'
import type { Admission, SeenSession, SessionInput, TicketAnswer } from '@venuta/core/rules'
import { InMemoryImageStore, type InMemoryPayments } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { asc, eq } from 'drizzle-orm'
import { event } from '#/modules/event/event.router'
import type { EventFormInput } from '#/modules/event/event-input'
import type { PromoCodeFormInput } from '#/modules/event/promo-code-input'
import type { ORPCContext } from '#/orpc/procedures'
import {
  createTestAuth,
  emailOf,
  newSignUp,
  onOwnConnection,
  ownedOrg,
  signedInPerson,
  signUpVerifiedAndSignIn,
  testContext,
} from './auth'
import { guestEmail } from './guests'
import { connectStripe } from './organization'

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
  currency: 'EUR',
}

/** What `orgWithPublishedEvent` changes from `summit`, and its Ticket Type's capacity. */
export type PublishedEventInput = Partial<EventFormInput> & { capacity?: number | null }

/**
 * An Org with one Event, `summit` unless `input` says otherwise, Published
 * unless `draft`. Its one free Ticket Type takes `capacity`, no limit by default.
 */
export async function orgWithPublishedEvent(
  { capacity = null, ...input }: PublishedEventInput = {},
  { draft = false } = {},
) {
  const org = await orgWithEvent({ ...summit, ...input })
  const { created } = org
  const [ticket] = await call(
    event.ticketTypes,
    { orgSlug: org.slug, code: created.shortCode },
    { context: org.owner },
  )
  if (!ticket) throw new Error('No Ticket Type')
  if (capacity !== null) {
    await call(
      event.updateTicketType,
      {
        orgSlug: org.slug,
        code: created.shortCode,
        ticketTypeId: ticket.id,
        version: ticket.version,
        ticketType: { ...ticket, ...alwaysOnSale, capacity },
      },
      { context: org.owner },
    )
  }
  const current = draft ? created : await publish(org.owner, org.slug, created)
  return {
    ...org,
    code: created.shortCode,
    id: created.id,
    eventSlug: created.slug,
    ticketTypeId: ticket.id,
    current,
  }
}

/** What a ticket for the whole Event admits to. */
export const wholeEvent = { kind: 'event' } as const

/** What a ticket for some `days`, as dates, admits to. */
export const onDays = (...days: string[]) => ({ kind: 'days', days }) as const

/** What the Ticket Type form sends for one for the whole Event without a start or an end of sales. */
export const alwaysOnSale = {
  admits: wholeEvent,
  salesStartAt: null,
  salesEndAt: null,
  timeZone: summit.timeZone,
}

/** Changes when the Event's Ticket Type `id` is on sale, straight in the database: also after an Order. */
export function setSales(
  context: ORPCContext,
  id: string,
  period: { salesStartAt?: Date | null; salesEndAt?: Date | null },
) {
  return context.getDb().update(schema.ticketType).set(period).where(eq(schema.ticketType.id, id))
}

/** Limits the Event's Ticket Type `ticketTypeId` to `sessions`, straight in the database: also to none. */
export async function limitToSessions(
  { id: eventId, orgId: organizationId, owner }: Pick<PublishedOrg, 'id' | 'orgId' | 'owner'>,
  ticketTypeId: string,
  sessions: { id: string }[],
) {
  const db = owner.getDb()
  await db
    .update(schema.ticketType)
    .set({ sessionScope: 'listed' })
    .where(eq(schema.ticketType.id, ticketTypeId))
  if (!sessions.length) return
  await db
    .insert(schema.ticketTypeSession)
    .values(sessions.map(({ id }) => ({ organizationId, eventId, ticketTypeId, sessionId: id })))
}

export function addFreeTicketType(
  org: PublishedOrg,
  capacity: number | null = null,
  change: { name?: string; admits?: Admission<string> } = {},
) {
  return call(
    event.addTicketType,
    {
      code: org.code,
      orgSlug: org.slug,
      ticketType: {
        name: 'VIP',
        priceCents: 0,
        vatRateBp: 2000,
        capacity,
        ...alwaysOnSale,
        ...change,
      },
    },
    { context: org.owner },
  )
}

/** The first Ticket Type of the Event with short code `code`, in any Org, as registering on it needs. */
export async function firstTicketTypeOf(context: ORPCContext, code: string) {
  const [first] = await context
    .getDb()
    .select({ id: schema.ticketType.id })
    .from(schema.ticketType)
    .innerJoin(schema.event, eq(schema.event.id, schema.ticketType.eventId))
    .where(eq(schema.event.shortCode, code))
    .orderBy(asc(schema.ticketType.createdAt), asc(schema.ticketType.id))
    .limit(1)
  if (!first) throw new Error(`No Event ${code}`)
  return first.id
}

type AskingOrg = Pick<PublishedOrg, 'slug' | 'code'>

/** Adds a question of the Org's own to its Event, as the context's Person. */
export function addQuestion(context: ORPCContext, org: AskingOrg, question: QuestionInput) {
  return call(event.addQuestion, { orgSlug: org.slug, code: org.code, question }, { context })
}

/** Adds a ready-made question to the Org's Event, as the context's Person. */
export function addPresetQuestion(context: ORPCContext, org: AskingOrg, preset: QuestionPreset) {
  return call(event.addPresetQuestion, { orgSlug: org.slug, code: org.code, preset }, { context })
}

type PromoCodeEntry = Partial<PromoCodeFormInput> & Pick<PromoCodeFormInput, 'code'>

/** What the promo code form sends for `promoCode`: no discount or limits unless it has them. */
const promoCodeEntry = (promoCode: PromoCodeEntry): PromoCodeFormInput => ({
  discount: null,
  ticketTypeIds: null,
  maxTickets: null,
  startsAt: null,
  endsAt: null,
  timeZone: summit.timeZone,
  ...promoCode,
})

/** Adds a promo code to the Org's Event, as the context's Person: no discount or limits unless `promoCode` has them. */
export function addPromoCode(context: ORPCContext, org: AskingOrg, promoCode: PromoCodeEntry) {
  return call(
    event.addPromoCode,
    { orgSlug: org.slug, code: org.code, promoCode: promoCodeEntry(promoCode) },
    { context },
  )
}

/** Replaces the promo code `stored` with `promoCode`, as the context's Person: no discount or limits unless it has them. */
export function updatePromoCode(
  context: ORPCContext,
  org: AskingOrg,
  { id, version }: { id: string; version: number },
  promoCode: PromoCodeEntry,
) {
  return call(
    event.updatePromoCode,
    {
      orgSlug: org.slug,
      code: org.code,
      promoCodeId: id,
      version,
      promoCode: promoCodeEntry(promoCode),
    },
    { context },
  )
}

/**
 * What a buyer ticks: the terms URL they accept, none by default, and whether they need an invoice.
 * `promoCode` is the one their page has.
 */
type BuyingInput = { acceptedTermsUrl?: string | null; needsInvoice?: boolean; promoCode?: string }

export async function placeOrder(
  context: ORPCContext,
  input: Omit<InferRouterInputs<typeof event.register>, 'times'>,
) {
  const [shown] = await context
    .getDb()
    .select({ startsAt: schema.event.startsAt, endsAt: schema.event.endsAt })
    .from(schema.event)
    .where(eq(schema.event.shortCode, input.code))
  if (!shown) throw new Error(`No Event ${input.code}`)
  const times = { startsAt: shown.startsAt.toISOString(), endsAt: shown.endsAt.toISOString() }
  return call(event.register, { ...input, times }, { context })
}

type RepeatInput = { repeat?: boolean; forMe?: boolean }

/**
 * Registers the context's Person for the Event with short code `code`, on
 * `ticketTypeId` or else its first Ticket Type, with `answers` to its questions. `admits` is what
 * they saw it admit to, and `sessions` the ones they chose.
 */
export async function register(
  context: ORPCContext,
  code: string,
  ticketTypeId?: string,
  {
    acceptedTermsUrl = null,
    needsInvoice = false,
    promoCode,
    answers = [],
    admits = wholeEvent,
    sessions,
  }: BuyingInput & {
    answers?: TicketAnswer[]
    admits?: Admission<string>
    sessions?: SeenSession[]
  } = {},
) {
  return placeOrder(context, {
    code,
    tickets: [
      {
        ticketTypeId: ticketTypeId ?? (await firstTicketTypeOf(context, code)),
        admits,
        quantity: 1,
        sessions: sessions && [sessions],
        answers: [answers],
      },
    ],
    acceptedTermsUrl,
    needsInvoice,
    promoCode,
  })
}

/** Cancels the ticket `registrationId` for the Event with short code `code`, as the context's Person. */
export function cancelTicket(context: ORPCContext, code: string, registrationId: string) {
  return call(event.cancelRegistration, { code, registrationId }, { context })
}

/** Cancels the context's Person's own ticket for the Event with short code `code`, as its page lists it. */
export async function cancelOwnTicket(context: ORPCContext, code: string) {
  const viewer = await call(event.getTickets, { code }, { context })
  const own = viewer.tickets.find((ticket) => ticket.own)
  if (!own) throw new Error(`No ticket of their own for Event ${code}`)
  return cancelTicket(context, code, own.id)
}

/** The host orders named tickets for the given Attendees. */
export function orderNamedTickets(
  org: PublishedOrg,
  attendees: NonNullable<OrderTickets[number]['attendees']>,
  ticketTypeId = org.ticketTypeId,
) {
  return placeOrder(org.owner, {
    code: org.code,
    tickets: [{ ticketTypeId, admits: wholeEvent, quantity: attendees.length, attendees }],
  })
}

/**
 * Ada's Order on an Event that names every ticket: her own ticket, Grace's, which Grace
 * claims by signing up, and Lin's, which stays unclaimed.
 */
export async function orderForOthers(org: PublishedOrg) {
  const buyer = await signedInPerson('Ada')
  const buyerEmail = await emailOf(buyer)
  const grace = newSignUp('Grace')
  const attendees = [
    { name: 'Ada', email: buyerEmail },
    { name: 'Grace', email: grace.email },
    { name: 'Lin', email: guestEmail('lin') },
  ]
  await placeOrder(buyer, {
    code: org.code,
    tickets: [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 3, attendees }],
  })
  const services = createTestAuth()
  const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, grace)
  return { buyer, buyerEmail, attendee: testContext(services, headers) }
}

/** Marks the ticket `registrationId` checked in at `at`, or clears the mark with null, straight in the database. */
export function markCheckedIn(
  context: ORPCContext,
  registrationId: string,
  at: Date | null = new Date(),
) {
  return context
    .getDb()
    .update(schema.registration)
    .set({ checkedInAt: at })
    .where(eq(schema.registration.id, registrationId))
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

/** The times of an Event that has started and not ended, for `moveEvent`. */
export const running = { startsAt: past.startsAt, endsAt: new Date('2099-05-20T14:00:00Z') }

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

/** The VIP Ticket Type `orgWithPaidTicketType` adds: 121.00 with 21% VAT. */
export const vip = { name: 'VIP', priceCents: 12100, vatRateBp: 2100 }

/**
 * `orgWithPublishedEvent` with Stripe connected and a paid VIP Ticket Type
 * that takes `capacity`, no limit by default.
 */
export async function orgWithPaidTicketType({
  capacity = null,
  ...input
}: PublishedEventInput = {}) {
  const org = await orgWithPublishedEvent(input)
  const accountId = await connectStripe(org)
  const paid = await call(
    event.addTicketType,
    { orgSlug: org.slug, code: org.code, ticketType: { ...vip, ...alwaysOnSale, capacity } },
    { context: org.owner },
  )
  return { ...org, accountId, paidTicketTypeId: paid.id }
}

/**
 * Chooses the Org's paid Ticket Type as the buyer, on the Org's Stripe, as
 * every request shares Stripe. Returns the Checkout it answered with.
 */
export async function buy(
  buyer: ORPCContext,
  org: { code: string; paidTicketTypeId: string; payments: InMemoryPayments },
  {
    tickets = [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1 }],
    ...buying
  }: BuyingInput & RepeatInput & { tickets?: OrderTickets } = {},
) {
  const { checkoutUrl } = await placeOrder(
    { ...buyer, payments: org.payments },
    { code: org.code, tickets, ...buying },
  )
  const checkout = org.payments.checkouts.at(-1)
  if (!checkoutUrl || checkout?.url !== checkoutUrl) throw new Error('No Checkout')
  return checkout
}

/** An image store whose every call, listed in `calls`, fails while the Event is locked. */
export function lockProbingImageStore(org: { owner: ORPCContext; id: string }) {
  const calls: string[] = []
  /** Takes the Event's lock from another connection, failing if it is held. */
  async function whileUnlocked(name: string) {
    await onOwnConnection(org.owner)
      .getDb()
      .select({ id: schema.event.id })
      .from(schema.event)
      .where(eq(schema.event.id, org.id))
      .for('no key update', { noWait: true })
    calls.push(name)
  }
  class ProbingImageStore extends InMemoryImageStore {
    override async put(...args: Parameters<InMemoryImageStore['put']>) {
      await whileUnlocked('put')
      await super.put(...args)
    }
    override async copy(from: string, to: string) {
      await whileUnlocked('copy')
      await super.copy(from, to)
    }
    override async delete(key: string) {
      await whileUnlocked('delete')
      await super.delete(key)
    }
  }
  return { imageStore: new ProbingImageStore(), calls }
}

/** Closes the Event's details `daysBefore` days before it starts, or with null when it ends, from its current version. */
export async function closeDetails(
  org: { owner: ORPCContext; slug: string; code: string },
  daysBefore: number | null,
) {
  const input = { orgSlug: org.slug, code: org.code, version: await versionOf(org), daysBefore }
  return call(event.setDetailsClose, input, { context: org.owner })
}

/** Times that start in 3 days, for `moveEvent`: a closing 7 days before is over, one 1 day before isn't. */
export function inThreeDays() {
  const startsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
  return { startsAt, endsAt: new Date(startsAt.getTime() + 60 * 60 * 1000) }
}

/** A Published Event from 20 to 22 May 2099 in UTC, with a free day ticket for `dates`. */
export async function orgWithDayTicket(dates: string[]) {
  const org = await orgWithPublishedEvent({ endsAt: '2099-05-22T17:00', timeZone: 'UTC' })
  return {
    ...org,
    dayTicket: await addFreeTicketType(org, null, { name: 'Day ticket', admits: onDays(...dates) }),
  }
}

/** Adds a Session `title` to the Org's Event, by default one people choose on Day 1 from 10:00 to 11:00. */
export function addSession(
  org: AskingOrg & { owner: ORPCContext },
  title: string,
  change: Partial<SessionInput> = {},
) {
  const session = { title, day: 1, startsAt: '10:00', endsAt: '11:00', ...change }
  return call(
    event.addSession,
    { orgSlug: org.slug, code: org.code, session },
    { context: org.owner },
  )
}

/** Shows the Event's agenda to visitors, or hides it, from its current version. */
export async function showAgenda(
  org: { owner: ORPCContext; slug: string; code: string },
  shown = true,
) {
  const input = { orgSlug: org.slug, code: org.code, version: await versionOf(org), shown }
  return call(event.setAgendaShown, input, { context: org.owner })
}

/** Moves the Event so that it lasts three days and today is Day `day`: 0 is the day before it. */
export function moveToDay(org: { owner: ORPCContext; id: string }, day: number) {
  const startsAt = Date.now() - (day - 1) * 86_400_000
  return moveEvent(org.owner, org.id, {
    startsAt: new Date(startsAt),
    endsAt: new Date(startsAt + 2 * 86_400_000 + 3_600_000),
  })
}

/** The titles of the Sessions on each of the Person's tickets, as My tickets lists them. */
export async function sessionsOnTickets(context: ORPCContext, org: PublishedOrg) {
  const { tickets } = await call(event.getTickets, { code: org.code }, { context })
  return tickets.map(({ sessions }) => sessions.map(({ title }) => title))
}

/** How many chose each of the Event's Sessions, by title. */
export async function chosenCounts(org: PublishedOrg) {
  const input = { orgSlug: org.slug, code: org.code }
  const sessions = await call(event.sessions, input, { context: org.owner })
  return Object.fromEntries(sessions.map(({ title, chosenCount }) => [title, chosenCount]))
}
