import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { order } from '../schema/index.ts'
import { createTestDatabase, type TestDatabase } from '../testing/index.ts'

let database: TestDatabase
let pool: pg.Pool

beforeAll(async () => {
  database = await createTestDatabase()
  pool = new pg.Pool({ connectionString: database.url })
  await pool.query(`
    insert into organization (id, name, slug, support_email) values ('org', 'Org', 'org', 'help@org.example');
    insert into person (id, name, email)
      values ('ada', 'Ada', 'ada@example.com'), ('bob', 'Bob', 'bob@example.com');
    insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
      values ('event', 'org', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
        'Europe/Athens', 'https://example.com/join', 'abcd2345', 'EUR');
    insert into ticket_type (id, org_id, event_id, name) values ('tt', 'org', 'event', 'General');
    insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
      values ('order', 'org', 'event', 'ada', 0, 'EUR', 'completed');
  `)
})

afterAll(async () => {
  await pool?.end()
  await database?.drop()
})

const registration = {
  order_id: 'order' as string | null,
  status: 'active',
  price_cents: 0,
  vat_rate_bp: 0,
  vat_amount_cents: 0,
}

let next = 0

function insertRegistration(values: Partial<typeof registration>, personId = 'ada') {
  const row = { ...registration, ...values }
  return pool.query(
    `insert into registration
      (id, org_id, event_id, ticket_type_id, person_id, order_id, status, price_cents, vat_rate_bp, vat_amount_cents)
      values ($1, 'org', 'event', 'tt', $2, $3, $4, $5, $6, $7)`,
    [
      `reg-${next++}`,
      personId,
      row.order_id,
      row.status,
      row.price_cents,
      row.vat_rate_bp,
      row.vat_amount_cents,
    ],
  )
}

function insertOrder(values: { id?: string; total_cents?: number; status?: string }) {
  return pool.query(
    `insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
      values ($1, 'org', 'event', 'ada', $2, 'EUR', $3)`,
    [values.id ?? `order-${next++}`, values.total_cents ?? 0, values.status ?? 'completed'],
  )
}

describe('a Registration', () => {
  it.each<[string, Partial<typeof registration>, string]>([
    ['without an Order', { order_id: null }, '23502'],
    ['with a negative price', { price_cents: -1 }, '23514'],
    ['with a negative VAT rate', { vat_rate_bp: -1 }, '23514'],
    ['with a VAT rate over 100%', { vat_rate_bp: 10001 }, '23514'],
    ['with a negative VAT amount', { vat_amount_cents: -1 }, '23514'],
    ['with an unknown status', { status: 'refunded' }, '23514'],
  ])('is refused %s', async (_case, values, code) => {
    await expect(insertRegistration(values, 'bob')).rejects.toMatchObject({ code })
  })

  it('may be pending, which counts as the Person’s one place at the Event', async () => {
    await insertRegistration({
      status: 'pending',
      price_cents: 12100,
      vat_rate_bp: 2100,
      vat_amount_cents: 2100,
    })

    await expect(insertRegistration({ status: 'active' })).rejects.toMatchObject({ code: '23505' })
  })
})

function insertTicketType(vatRateBp: number) {
  return pool.query(
    `insert into ticket_type (id, org_id, event_id, name, vat_rate_bp)
      values ($1, 'org', 'event', 'VIP', $2)`,
    [`tt-${next++}`, vatRateBp],
  )
}

describe('a Ticket Type', () => {
  it.each([0, 2100, 10000])('may have a VAT rate of %i bp', async (vatRateBp) => {
    await expect(insertTicketType(vatRateBp)).resolves.toBeDefined()
  })

  it.each([-1, 10001])('is refused a VAT rate of %i bp', async (vatRateBp) => {
    await expect(insertTicketType(vatRateBp)).rejects.toMatchObject({ code: '23514' })
  })

  it('is free, at 0% VAT and version 0, unless set', async () => {
    const { rows } = await pool.query(
      `select price_cents, vat_rate_bp, version from ticket_type where id = 'tt'`,
    )
    // pg returns a bigint as text; Drizzle's `mode: 'number'` reads it as a number.
    expect(rows).toEqual([{ price_cents: '0', vat_rate_bp: 0, version: 0 }])
  })
})

describe('an Event', () => {
  it.each([
    ['without a currency', null, '23502'],
    ['with a currency code longer than 3 letters', 'EURO', '22001'],
  ])('is refused %s', async (_case, currency, code) => {
    await expect(
      pool.query(
        `insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
          values ($1, 'org', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
            'Europe/Athens', 'https://example.com/join', $2, $3)`,
        [`event-${next}`, `zzzz${String(next++).padStart(4, '2')}`.slice(0, 8), currency],
      ),
    ).rejects.toMatchObject({ code })
  })
})

describe('an Order', () => {
  it.each([
    ['with a negative total', { total_cents: -1 }],
    ['with an unknown status', { status: 'refunded' }],
  ])('is refused %s', async (_case, values) => {
    await expect(insertOrder(values)).rejects.toMatchObject({ code: '23514' })
  })

  it.each(['pending', 'completed', 'cancelled'])('may be %s', async (status) => {
    await expect(insertOrder({ status })).resolves.toBeDefined()
  })
})

describe('money', () => {
  it('holds more than an integer column can and reads back as a number', async () => {
    const id = `order-${next++}`
    const totalCents = 2 ** 31 * 100
    await insertOrder({ id, total_cents: totalCents })

    const [row] = await drizzle(pool)
      .select({ totalCents: order.totalCents })
      .from(order)
      .where(eq(order.id, id))
    expect(row).toEqual({ totalCents })
  })
})
