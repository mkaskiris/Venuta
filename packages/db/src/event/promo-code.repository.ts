import {
  and,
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

/** What an owner or admin sets on a promo code, as stored. */
export type PromoCodeValues = Pick<
  typeof promoCode.$inferInsert,
  'code' | 'discountBp' | 'discountCents' | 'maxTickets' | 'startsAt' | 'endsAt'
>

const own: Record<'orgId' | 'eventId' | 'id', SQL> = {
  orgId: qualified(promoCode, promoCode.organizationId),
  eventId: qualified(promoCode, promoCode.eventId),
  id: qualified(promoCode, promoCode.id),
}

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
  ticketTypes: sql<{ id: string; name: string }[]>`(select coalesce(
      json_agg(json_build_object('id', ${qualified(ticketType, ticketType.id)},
        'name', ${qualified(ticketType, ticketType.name)})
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
  usedCount: sql<number>`(select count(*)::int from ${registration}
    where ${qualified(registration, registration.promoCodeId)} = ${own.id}
      and ${qualified(registration, registration.eventId)} = ${own.eventId}
      and ${qualified(registration, registration.organizationId)} = ${own.orgId}
      and ${qualified(registration, registration.status)} in ('pending', 'active'))`,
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

export async function findOnEvent(
  tx: EventTx,
  of: LockedEvent,
  which: { id: string } | { code: string },
): Promise<PromoCodeRow | undefined> {
  const [found] = await tx
    .select(promoCodeFields)
    .from(promoCode)
    .where(
      and(
        underEvent(of, promoCode),
        'id' in which ? eq(promoCode.id, which.id) : eq(promoCode.code, which.code),
      ),
    )
  return found
}

/** Whether each of `ticketTypeIds`, which are distinct, is on the Event. */
export async function areOnEvent(
  tx: EventTx,
  of: LockedEvent,
  ticketTypeIds: string[],
): Promise<boolean> {
  const found = await tx
    .select({ id: ticketType.id })
    .from(ticketType)
    .where(and(underEvent(of, ticketType), inArray(ticketType.id, ticketTypeIds)))
  return found.length === ticketTypeIds.length
}

/** Adds a promo code limited to `ticketTypeIds`, which must be on the Event; none covers all of them. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  values: PromoCodeValues & { id: string },
  ticketTypeIds: string[],
): Promise<Result<PromoCodeRow, 'PROMO_CODE_TAKEN'>> {
  const parent = { organizationId: of.organizationId, eventId: of.id }
  const [inserted] = await tx
    .insert(promoCode)
    .values({ ...values, ...parent })
    .onConflictDoNothing({ target: [promoCode.eventId, promoCode.code] })
    .returning({ id: promoCode.id })
  if (!inserted) return fail('PROMO_CODE_TAKEN')
  if (ticketTypeIds.length) {
    await tx
      .insert(promoCodeTicketType)
      .values(
        ticketTypeIds.map((ticketTypeId) => ({ ...parent, promoCodeId: values.id, ticketTypeId })),
      )
  }
  const row = await findOnEvent(tx, of, { id: values.id })
  if (!row) throw new Error(`Promo code ${values.id} was not inserted`)
  return ok(row)
}
