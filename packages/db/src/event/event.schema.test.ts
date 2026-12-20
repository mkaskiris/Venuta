import { eq } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb, type Db } from '../index.ts'
import { order, registration } from '../schema/index.ts'
import {
  createEmptyTestDatabase,
  createTestDatabase,
  migrationsFolder,
  type TestDatabase,
} from '../testing/index.ts'
import { withLockedEvent } from './event.repository.ts'
import { register } from './registration.repository.ts'

let database: TestDatabase
let pool: pg.Pool

const eventFixture = `
  insert into organization (id, name, slug, support_email) values ('org', 'Org', 'org', 'help@org.example');
  insert into person (id, name, email)
    values ('ada', 'Ada', 'ada@example.com'), ('bob', 'Bob', 'bob@example.com');
  insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
    values ('event', 'org', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
      'Europe/Athens', 'https://example.com/join', 'abcd2345', 'EUR');
  insert into ticket_type (id, org_id, event_id, name) values ('tt', 'org', 'event', 'General');
  insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
    values ('order', 'org', 'event', 'ada', 0, 'EUR', 'completed');
`

beforeAll(async () => {
  database = await createTestDatabase()
  pool = new pg.Pool({ connectionString: database.url })
  await pool.query(eventFixture)
})

afterAll(async () => {
  await pool?.end()
  await database?.drop()
})

const registrationDefaults = {
  person_id: null as string | null,
  attendee_name: null as string | null,
  attendee_email: null as string | null,
  order_id: 'order' as string | null,
  status: 'active',
  price_cents: 0,
  vat_rate_bp: 0,
  vat_amount_cents: 0,
}

let next = 0

async function insertRegistration(values: Partial<typeof registrationDefaults>) {
  const id = `reg-${next++}`
  const row = { ...registrationDefaults, ...values }
  await pool.query(
    `insert into registration
      (id, org_id, event_id, ticket_type_id, person_id, order_id, status, price_cents, vat_rate_bp, vat_amount_cents,
       attendee_name, attendee_email, cancelled_at)
      values ($1, 'org', 'event', 'tt', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      row.person_id,
      row.order_id,
      row.status,
      row.price_cents,
      row.vat_rate_bp,
      row.vat_amount_cents,
      row.attendee_name,
      row.attendee_email,
      row.status === 'cancelled' ? new Date() : null,
    ],
  )
  return id
}

function insertOrder(values: { id?: string; total_cents?: number; status?: string }) {
  return pool.query(
    `insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
      values ($1, 'org', 'event', 'ada', $2, 'EUR', $3)`,
    [values.id ?? `order-${next++}`, values.total_cents ?? 0, values.status ?? 'completed'],
  )
}

async function applyMigrations(db: Db, from: number, to?: number) {
  const migrations = readMigrationFiles({ migrationsFolder })
  for (const { sql } of migrations.slice(from, to)) await db.$client.query(sql.join('\n'))
}

it('replaces pasted image URLs with empty image keys', async () => {
  const upgrade = await createEmptyTestDatabase()
  const db = createDb(upgrade.url)
  try {
    const imageMigration = 23
    await applyMigrations(db, 0, imageMigration)
    await db.$client.query(eventFixture)
    await db.$client.query(`
      insert into profile (person_id, name, avatar_url) values ('ada', 'Ada', 'https://example.com/ada.png');
      update organization set logo = 'https://example.com/org.png' where id = 'org';
    `)
    await applyMigrations(db, imageMigration)
    const columns = await db.$client.query(`
      select table_name, column_name, data_type, is_nullable from information_schema.columns
      where table_schema = 'public' and (
        (table_name = 'profile' and column_name in ('avatar_url', 'photo_key'))
        or (table_name = 'event' and column_name = 'cover_key')
      ) order by table_name
    `)
    expect(columns.rows).toEqual([
      { table_name: 'event', column_name: 'cover_key', data_type: 'text', is_nullable: 'YES' },
      { table_name: 'profile', column_name: 'photo_key', data_type: 'text', is_nullable: 'YES' },
    ])
    const images = await db.$client.query(`
      select photo_key, cover_key, logo from profile, event join organization on event.org_id = organization.id
      where person_id = 'ada' and org_id = 'org'
    `)
    expect(images.rows).toEqual([{ photo_key: null, cover_key: null, logo: null }])
  } finally {
    await db.$client.end()
    await upgrade.drop()
  }
})

describe('a Registration', () => {
  it('gives each seat in existing and new group Orders its own token and no Check-in', async () => {
    const upgrade = await createEmptyTestDatabase()
    const db = createDb(upgrade.url)
    try {
      const checkInMigration = 21
      await applyMigrations(db, 0, checkInMigration)
      await db.$client.query(eventFixture)
      await db.$client.query(`
        insert into registration (id, org_id, event_id, ticket_type_id, order_id, price_cents, vat_rate_bp, vat_amount_cents, version)
        values ('old-1', 'org', 'event', 'tt', 'order', 0, 0, 0, 3),
               ('old-2', 'org', 'event', 'tt', 'order', 0, 0, 0, 0)
      `)
      await applyMigrations(db, checkInMigration)

      const line = {
        id: 'tt',
        registrations: [
          { id: 'new-1', attendee: null },
          { id: 'new-2', attendee: null },
        ],
        priceCents: 0,
        vatRateBp: 0,
        vatAmountCents: 0,
      }
      await withLockedEvent(db, { orgId: 'org', shortCode: 'abcd2345' }, (tx, event) =>
        register(tx, event, [line], 'ada', 'new-order'),
      )

      const rows = await db
        .select()
        .from(registration)
        .where(eq(registration.organizationId, 'org'))
        .orderBy(registration.id)
      expect(rows.map((row) => [row.id, row.version, row.checkedInAt])).toEqual([
        ['new-1', 0, null],
        ['new-2', 0, null],
        ['old-1', 3, null],
        ['old-2', 0, null],
      ])
      const tokens = rows.map((row) => row.checkInToken)
      for (const token of tokens) expect(token).toBeTypeOf('string')
      expect(new Set(tokens).size).toBe(4)
    } finally {
      await db.$client.end()
      await upgrade.drop()
    }
  })

  it('refuses a duplicate Check-in token even on a cancelled seat', async () => {
    const first = await insertRegistration({})
    const second = await insertRegistration({ status: 'cancelled' })
    await expect(
      pool.query(
        `update registration set check_in_token = (
          select check_in_token from registration where org_id = 'org' and id = $1
        ) where org_id = 'org' and id = $2`,
        [first, second],
      ),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('refuses Check-in while pending', async () => {
    const id = await insertRegistration({ status: 'pending' })
    await expect(
      pool.query(`update registration set checked_in_at = now() where org_id = 'org' and id = $1`, [
        id,
      ]),
    ).rejects.toMatchObject({ code: '23514', constraint: 'registration_checked_in_at' })
  })

  it.each(['active', 'cancelled'])('can be checked in and cleared while %s', async (status) => {
    const id = await insertRegistration({ status })
    const checkIn = (time: string | null) =>
      pool.query(
        `update registration set checked_in_at = $2 where org_id = 'org' and id = $1 returning checked_in_at`,
        [id, time],
      )
    expect((await checkIn('2026-07-01T12:30:00+03:00')).rows).toEqual([
      { checked_in_at: new Date('2026-07-01T09:30:00Z') },
    ])
    expect((await checkIn(null)).rows).toEqual([{ checked_in_at: null }])
  })

  it('has database defaults for version, Attendee email changes and Check-in', async () => {
    const { rows } = await pool.query(`
      select column_name, data_type, is_nullable, column_default from information_schema.columns
      where table_schema = 'public' and table_name = 'registration'
        and column_name in ('version', 'attendee_email_changes', 'check_in_token', 'checked_in_at')
      order by column_name collate "C"
    `)
    const defaults = { data_type: 'integer', is_nullable: 'NO', column_default: '0' }
    expect(rows).toEqual([
      { column_name: 'attendee_email_changes', ...defaults },
      {
        column_name: 'check_in_token',
        data_type: 'uuid',
        is_nullable: 'NO',
        column_default: 'gen_random_uuid()',
      },
      {
        column_name: 'checked_in_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      },
      { column_name: 'version', ...defaults },
    ])
  })

  it('indexes unclaimed live tickets by Attendee email across Events', async () => {
    const { rows } = await pool.query(`
      select indexdef from pg_indexes
      where schemaname = 'public' and tablename = 'registration'
        and indexname = 'registration_attendee_email_unclaimed_idx'
    `)
    expect(rows).toEqual([
      {
        indexdef: expect.stringContaining(
          "USING btree (attendee_email) WHERE ((person_id IS NULL) AND (status = ANY (ARRAY['pending'::text, 'active'::text])))",
        ),
      },
    ])
  })

  it.each<[string, Partial<typeof registrationDefaults>, string]>([
    ['with only an attendee name', { attendee_name: 'Bob' }, '23514'],
    ['with only an attendee email', { attendee_email: 'bob@example.com' }, '23514'],
    ['with a Person but no attendee details', { person_id: 'bob' }, '23514'],
    ['without an Order', { order_id: null }, '23502'],
    ['with a negative price', { price_cents: -1 }, '23514'],
    ['with a negative VAT rate', { vat_rate_bp: -1 }, '23514'],
    ['with a VAT rate over 100%', { vat_rate_bp: 10001 }, '23514'],
    ['with a negative VAT amount', { vat_amount_cents: -1 }, '23514'],
    ['with an unknown status', { status: 'refunded' }, '23514'],
  ])('is refused %s', async (_case, values, code) => {
    await expect(insertRegistration(values)).rejects.toMatchObject({ code })
  })

  it('allows two unnamed, unclaimed tickets for one Event', async () => {
    await insertRegistration({})
    await insertRegistration({})
  })

  it.each([
    'pending',
    'active',
  ])('reserves the attendee email while %s, even before claim', async (status) => {
    const attendee = { attendee_name: 'Bob', attendee_email: `${status}@example.com` }
    await insertRegistration({ ...attendee, status: 'cancelled' })
    await insertRegistration({ ...attendee, status })

    await expect(insertRegistration(attendee)).rejects.toMatchObject({ code: '23505' })
  })

  it('may be pending, which counts as the Person’s one place at the Event', async () => {
    const ada = { person_id: 'ada', attendee_name: 'Ada', attendee_email: 'ada@example.com' }
    await insertRegistration({
      ...ada,
      status: 'pending',
      price_cents: 12100,
      vat_rate_bp: 2100,
      vat_amount_cents: 2100,
    })

    await expect(
      insertRegistration({ ...ada, attendee_email: 'other@example.com' }),
    ).rejects.toMatchObject({ code: '23505' })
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
  it('defaults Name every ticket to false and refuses null', async () => {
    const { rows } = await pool.query(`select named_tickets from event where id = 'event'`)
    expect(rows).toEqual([{ named_tickets: false }])
    await expect(
      pool.query(`update event set named_tickets = null where id = 'event'`),
    ).rejects.toMatchObject({ code: '23502' })
  })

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
