import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import { fail, ok, type Result } from '../result.ts'
import { type EventTx, type LockedEvent, type RowOf, underEvent } from './event.repository.ts'
import { event, promoCode, promoCodeTicketType, registration, ticketType } from './event.schema.ts'

/** What an owner or admin enters for a promo code, as stored. */
export type PromoCodeValues = Pick<
  typeof promoCode.$inferInsert,
  'code' | 'discountBp' | 'discountCents' | 'maxTickets' | 'startsAt' | 'endsAt'
>

const own: Record<'orgId' | 'eventId' | 'id', SQL> = {
  orgId: qualified(promoCode, promoCode.organizationId),
  eventId: qualified(promoCode, promoCode.eventId),
  id: qualified(promoCode, promoCode.id),
}

const status: SQL = qualified(registration, registration.status)
const itsRegistrations: SQL = sql`from ${registration}
    where ${qualified(registration, registration.promoCodeId)} = ${own.id}
      and ${qualified(registration, registration.eventId)} = ${own.eventId}
      and ${qualified(registration, registration.organizationId)} = ${own.orgId}`

const promoCodeFields = {
  id: promoCode.id,
  code: promoCode.code,
  discountBp: promoCode.discountBp,
  discountCents: promoCode.discountCents,
  maxTickets: promoCode.maxTickets,
  startsAt: promoCode.startsAt,
  endsAt: promoCode.endsAt,
  turnedOffAt: promoCode.turnedOffAt,
  version: promoCode.version,
  /** The Ticket Types it is limited to, first created first; none when it covers all. */
  ticketTypes: sql<{ id: string; name: string; priceCents: number }[]>`(select coalesce(
      json_agg(json_build_object('id', ${qualified(ticketType, ticketType.id)},
        'name', ${qualified(ticketType, ticketType.name)},
        'priceCents', ${qualified(ticketType, ticketType.priceCents)})
        order by ${qualified(ticketType, ticketType.createdAt)}, ${qualified(ticketType, ticketType.id)}),
      '[]')
    from ${promoCodeTicketType}
    join ${ticketType} on ${qualified(ticketType, ticketType.id)} = ${qualified(promoCodeTicketType, promoCodeTicketType.ticketTypeId)}
      and ${qualified(ticketType, ticketType.eventId)} = ${own.eventId}
      and ${qualified(ticketType, ticketType.organizationId)} = ${own.orgId}
    where ${qualified(promoCodeTicketType, promoCodeTicketType.promoCodeId)} = ${own.id}
      and ${qualified(promoCodeTicketType, promoCodeTicketType.eventId)} = ${own.eventId}
      and ${qualified(promoCodeTicketType, promoCodeTicketType.organizationId)} = ${own.orgId})`,
  /** The places it holds: its pending and active Registrations. */
  usedCount: sql<number>`(select count(*)::int ${itsRegistrations}
    and ${status} in ('pending', 'active'))`,
  /** The tickets it sold: its active Registrations. */
  soldCount: sql<number>`(select count(*)::int ${itsRegistrations} and ${status} = 'active')`,
  /** The sum of the prices they sold at. */
  salesCents:
    sql<number>`(select coalesce(sum(${qualified(registration, registration.priceCents)}), 0)
    ${itsRegistrations} and ${status} = 'active')`.mapWith(Number),
  /** Whether a Registration ever carried it, a cancelled one too. */
  hasRegistrations: sql<boolean>`exists (select 1 ${itsRegistrations})`,
} as const

/** A promo code as its Event's workspace shows it. */
export type PromoCodeRow = RowOf<typeof promoCodeFields>

/** Rows after the promo code `cursor`, which must be in `scope`, in last-created-first order. */
function after(cursor: string | undefined, scope: SQL | undefined): SQL | undefined {
  if (!cursor) return undefined
  const at = sql`(select ${promoCode.createdAt} from ${promoCode} where ${and(eq(promoCode.id, cursor), scope)})`
  return or(lt(promoCode.createdAt, at), and(eq(promoCode.createdAt, at), lt(promoCode.id, cursor)))
}

/** The Org's Event with `shortCode`'s promo codes, last created first, or undefined when it has no such Event. */
export async function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  { cursor, limit }: PageRequest,
): Promise<Page<PromoCodeRow> | undefined> {
  const [found] = await db
    .select({ id: event.id })
    .from(event)
    .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
  if (!found) return undefined
  const scope = and(eq(promoCode.organizationId, orgId), eq(promoCode.eventId, found.id))
  const rows = await db
    .select(promoCodeFields)
    .from(promoCode)
    .where(and(scope, after(cursor, scope)))
    .orderBy(desc(promoCode.createdAt), desc(promoCode.id))
    .limit(limit + 1)
  return toPage(rows, limit)
}

/** The promo code `code`, in capitals, of the Published Event with `shortCode`, in any Org, or undefined. */
export async function findOfPublished(
  db: Db,
  shortCode: string,
  code: string,
): Promise<PromoCodeRow | undefined> {
  const [found] = await db
    .select(promoCodeFields)
    .from(promoCode)
    .innerJoin(
      event,
      and(eq(event.id, promoCode.eventId), eq(event.organizationId, promoCode.organizationId)),
    )
    .where(
      and(eq(event.shortCode, shortCode), eq(event.status, 'published'), eq(promoCode.code, code)),
    )
  return found
}

/** Whether the Published Event with `shortCode`, in any Org, has a code with a discount that is Working at `now`. */
export async function hasWorkingDiscount(db: Db, shortCode: string, now: Date): Promise<boolean> {
  // `promoCodeState` in core, as SQL: an Event can have any number of codes.
  const [found] = await db
    .select({ id: promoCode.id })
    .from(promoCode)
    .innerJoin(
      event,
      and(eq(event.id, promoCode.eventId), eq(event.organizationId, promoCode.organizationId)),
    )
    .where(
      and(
        eq(event.shortCode, shortCode),
        eq(event.status, 'published'),
        or(isNotNull(promoCode.discountBp), isNotNull(promoCode.discountCents)),
        isNull(promoCode.turnedOffAt),
        or(isNull(promoCode.endsAt), gt(promoCode.endsAt, now)),
        or(isNull(promoCode.startsAt), lte(promoCode.startsAt, now)),
        or(isNull(promoCode.maxTickets), gt(promoCode.maxTickets, promoCodeFields.usedCount)),
      ),
    )
    .limit(1)
  return found !== undefined
}

const thePromoCode = (of: LockedEvent, id: string): SQL | undefined =>
  and(underEvent(of, promoCode), eq(promoCode.id, id))

export async function findOnEvent(
  tx: EventTx,
  of: LockedEvent,
  which: { id: string } | { code: string },
): Promise<PromoCodeRow | undefined> {
  const [found] = await tx
    .select(promoCodeFields)
    .from(promoCode)
    .where(
      'id' in which
        ? thePromoCode(of, which.id)
        : and(underEvent(of, promoCode), eq(promoCode.code, which.code)),
    )
  return found
}

/** The text of each promo code limited to the Ticket Type `ticketTypeId`, in alphabetical order. */
export async function codesLimitedTo(
  tx: EventTx,
  of: LockedEvent,
  ticketTypeId: string,
): Promise<string[]> {
  const rows = await tx
    .select({ code: promoCode.code })
    .from(promoCode)
    .innerJoin(promoCodeTicketType, eq(promoCodeTicketType.promoCodeId, promoCode.id))
    .where(
      and(
        underEvent(of, promoCode),
        underEvent(of, promoCodeTicketType),
        eq(promoCodeTicketType.ticketTypeId, ticketTypeId),
      ),
    )
    .orderBy(asc(promoCode.code))
  return rows.map(({ code }) => code)
}

/** Whether each of `ticketTypeIds`, which are distinct, is on the Event. */
export async function areOnEvent(
  tx: EventTx,
  of: LockedEvent,
  ticketTypeIds: string[],
): Promise<boolean> {
  if (!ticketTypeIds.length) return true
  const found = await tx
    .select({ id: ticketType.id })
    .from(ticketType)
    .where(and(underEvent(of, ticketType), inArray(ticketType.id, ticketTypeIds)))
  return found.length === ticketTypeIds.length
}

async function limitTo(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  ticketTypeIds: string[],
): Promise<void> {
  if (!ticketTypeIds.length) return
  const parent = { organizationId: of.organizationId, eventId: of.id, promoCodeId: id }
  await tx
    .insert(promoCodeTicketType)
    .values(ticketTypeIds.map((ticketTypeId) => ({ ...parent, ticketTypeId })))
}

/** Adds a promo code limited to `ticketTypeIds`, which must be on the Event; none covers all of them. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  values: PromoCodeValues & { id: string },
  ticketTypeIds: string[],
): Promise<Result<PromoCodeRow, 'PROMO_CODE_TAKEN'>> {
  const [inserted] = await tx
    .insert(promoCode)
    .values({ ...values, organizationId: of.organizationId, eventId: of.id })
    .onConflictDoNothing({ target: [promoCode.eventId, promoCode.code] })
    .returning({ id: promoCode.id })
  if (!inserted) return fail('PROMO_CODE_TAKEN')
  await limitTo(tx, of, values.id, ticketTypeIds)
  const row = await findOnEvent(tx, of, { id: values.id })
  if (!row) throw new Error(`Promo code ${values.id} was not inserted`)
  return ok(row)
}

/**
 * Changes the promo code `id`, which must be on the Event. `ticketTypeIds`, when given, replaces
 * the Ticket Types it is limited to; none covers all of them.
 */
export async function update(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  values: Partial<PromoCodeValues> & { turnedOffAt?: Date | null },
  ticketTypeIds?: string[],
): Promise<PromoCodeRow> {
  if (ticketTypeIds) {
    await tx
      .delete(promoCodeTicketType)
      .where(and(underEvent(of, promoCodeTicketType), eq(promoCodeTicketType.promoCodeId, id)))
    await limitTo(tx, of, id, ticketTypeIds)
  }
  const [updated] = await tx
    .update(promoCode)
    .set(values)
    .where(thePromoCode(of, id))
    .returning(promoCodeFields)
  if (!updated) throw new Error(`Promo code ${id} was not updated`)
  return updated
}

export async function remove(tx: EventTx, of: LockedEvent, id: string): Promise<void> {
  await tx.delete(promoCode).where(thePromoCode(of, id))
}
