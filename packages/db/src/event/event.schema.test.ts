import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDatabase, type TestDatabase } from '../testing/index.ts'

let database: TestDatabase
let pool: pg.Pool

beforeAll(async () => {
  database = await createTestDatabase()
  pool = new pg.Pool({ connectionString: database.url })
  await pool.query(`
    insert into organization (id, name, slug) values ('org', 'Org', 'org');
    insert into person (id, name, email)
      values ('ada', 'Ada', 'ada@example.com'), ('bob', 'Bob', 'bob@example.com');
    insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code)
      values ('event', 'org', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
        'Europe/Athens', 'https://example.com/join', 'abcd2345');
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

function insertOrder(values: { total_cents?: number; status?: string }) {
  return pool.query(
    `insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
      values ($1, 'org', 'event', 'ada', $2, 'EUR', $3)`,
    [`order-${next++}`, values.total_cents ?? 0, values.status ?? 'completed'],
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
