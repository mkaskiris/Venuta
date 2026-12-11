import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDatabase, type TestDatabase } from '../testing/index.ts'

let database: TestDatabase
let pool: pg.Pool

beforeAll(async () => {
  database = await createTestDatabase()
  pool = new pg.Pool({ connectionString: database.url })
})

afterAll(async () => {
  await pool?.end()
  await database?.drop()
})

describe('tenant foreign keys', () => {
  it('refuses a Ticket Type whose Org differs from its Event’s Org', async () => {
    await pool.query(`
      insert into organization (id, name, slug, support_email)
        values ('org-a', 'A', 'a', 'help@a.example'), ('org-b', 'B', 'b', 'help@b.example');
      insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
        values ('event-a', 'org-a', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
          'Europe/Athens', 'https://example.com/join', 'abcd2345', 'EUR');
    `)

    await expect(
      pool.query(
        `insert into ticket_type (id, org_id, event_id, name) values ('tt', 'org-b', 'event-a', 'General')`,
      ),
    ).rejects.toMatchObject({ code: '23503' })
  })

  it('refuses a Registration whose Ticket Type or Order belongs to another Event', async () => {
    await pool.query(`
      insert into organization (id, name, slug, support_email) values ('org-c', 'C', 'c', 'help@c.example');
      insert into person (id, name, email) values ('person-c', 'Ada', 'ada@example.com');
      insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
        values
          ('event-c1', 'org-c', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
            'Europe/Athens', 'https://example.com/join', 'cdef2345', 'EUR'),
          ('event-c2', 'org-c', 'Meetup', '2026-08-01T10:00Z', '2026-08-01T18:00Z',
            'Europe/Athens', 'https://example.com/join', 'cdef6789', 'EUR');
      insert into ticket_type (id, org_id, event_id, name)
        values ('tt-c1', 'org-c', 'event-c1', 'General'), ('tt-c2', 'org-c', 'event-c2', 'General');
      insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
        values
          ('order-c1', 'org-c', 'event-c1', 'person-c', 0, 'EUR', 'completed'),
          ('order-c2', 'org-c', 'event-c2', 'person-c', 0, 'EUR', 'completed');
    `)
    const registerOn = (id: string, ticketTypeId: string, orderId: string) =>
      pool.query(
        `insert into registration
          (id, org_id, event_id, ticket_type_id, order_id, person_id, price_cents, vat_rate_bp, vat_amount_cents)
          values ($1, 'org-c', 'event-c1', $2, $3, 'person-c', 0, 0, 0)`,
        [id, ticketTypeId, orderId],
      )

    await expect(registerOn('reg-1', 'tt-c2', 'order-c1')).rejects.toMatchObject({
      code: '23503',
      constraint: 'registration_org_id_event_id_ticket_type_id_fk',
    })
    await expect(registerOn('reg-2', 'tt-c1', 'order-c2')).rejects.toMatchObject({
      code: '23503',
      constraint: 'registration_org_id_event_id_order_id_fk',
    })
    await expect(registerOn('reg-3', 'tt-c1', 'order-c1')).resolves.toBeDefined()
  })

  it("refuses a payment in another Org than its Order's, a second one for an Order, and a provider id used twice", async () => {
    await pool.query(`
      insert into organization (id, name, slug, support_email)
        values ('org-d', 'D', 'd', 'help@d.example'), ('org-e', 'E', 'e', 'help@e.example');
      insert into person (id, name, email) values ('person-d', 'Ada', 'ada@d.example');
      insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
        values ('event-d', 'org-d', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
          'Europe/Athens', 'https://example.com/join', 'defg2345', 'EUR');
      insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
        values
          ('order-d1', 'org-d', 'event-d', 'person-d', 12100, 'EUR', 'pending'),
          ('order-d2', 'org-d', 'event-d', 'person-d', 12100, 'EUR', 'pending');
    `)
    const pay = (id: string, orgId: string, orderId: string, checkoutId: string | null) =>
      pool.query(
        `insert into payment
          (id, org_id, order_id, provider, provider_account_id, provider_checkout_id, amount_cents, currency, status)
          values ($1, $2, $3, 'stripe', 'acct_d', $4, 12100, 'EUR', 'pending')`,
        [id, orgId, orderId, checkoutId],
      )

    await expect(pay('pay-1', 'org-e', 'order-d1', null)).rejects.toMatchObject({
      code: '23503',
    })
    await expect(pay('pay-2', 'org-d', 'order-d1', 'cs_1')).resolves.toBeDefined()
    await expect(pay('pay-3', 'org-d', 'order-d1', null)).rejects.toMatchObject({
      code: '23505',
      constraint: 'payment_order_id_unique',
    })
    await expect(pay('pay-4', 'org-d', 'order-d2', 'cs_1')).rejects.toMatchObject({
      code: '23505',
      constraint: 'payment_provider_checkout_id_unique',
    })
    await expect(pay('pay-5', 'org-d', 'order-d2', null)).resolves.toBeDefined()
  })

  it("refuses a refund in another Org than its payment's, and a provider refund id used twice", async () => {
    await pool.query(`
      insert into organization (id, name, slug, support_email)
        values ('org-f', 'F', 'f', 'help@f.example'), ('org-g', 'G', 'g', 'help@g.example');
      insert into person (id, name, email) values ('person-f', 'Ada', 'ada@f.example');
      insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
        values ('event-f', 'org-f', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
          'Europe/Athens', 'https://example.com/join', 'fghj2345', 'EUR');
      insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
        values ('order-f', 'org-f', 'event-f', 'person-f', 12100, 'EUR', 'completed');
      insert into payment
        (id, org_id, order_id, provider, provider_account_id, amount_cents, currency, status)
        values ('pay-f', 'org-f', 'order-f', 'stripe', 'acct_f', 12100, 'EUR', 'succeeded');
    `)
    const refund = (id: string, orgId: string, refundId: string) =>
      pool.query(
        `insert into refund (id, org_id, payment_id, provider_refund_id, amount_cents, status, created_at)
          values ($1, $2, 'pay-f', $3, 5000, 'succeeded', now())`,
        [id, orgId, refundId],
      )

    await expect(refund('refund-1', 'org-g', 're_1')).rejects.toMatchObject({ code: '23503' })
    await expect(refund('refund-2', 'org-f', 're_1')).resolves.toBeDefined()
    await expect(refund('refund-3', 'org-f', 're_1')).rejects.toMatchObject({
      code: '23505',
      constraint: 'refund_provider_refund_id_unique',
    })
  })

  it('include org_id on both sides whenever both tables are tenant-owned', async () => {
    // Without org_id in the key, a row can point at another Org's row.
    const { rows } = await pool.query<{ name: string }>(`
      select c.conrelid::regclass || '.' || c.conname as name
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'org_id'
      join pg_attribute fa on fa.attrelid = c.confrelid and fa.attname = 'org_id'
      where c.contype = 'f'
        and coalesce(array_position(c.conkey, a.attnum) <> array_position(c.confkey, fa.attnum), true)
      order by name
    `)

    expect(rows.map((row) => row.name)).toEqual([])
  })
})
