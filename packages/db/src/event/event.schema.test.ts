import { eq } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb, type Db } from '../index.ts'
import { order, promoCode, registration } from '../schema/index.ts'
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

/** An Event `<id>` with a Ticket Type `<id>-tt` and an Order `<id>-order`. Adds the Org if it is new. */
async function insertEvent(id: string, org = `${id}-org`) {
  await pool.query(
    `insert into organization (id, name, slug, support_email)
      values ($1, 'Org', $1, 'help@org.example') on conflict do nothing`,
    [org],
  )
  await pool.query(
    `insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
      values ($2, $1, 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
        'Europe/Athens', 'https://example.com/join', $3, 'EUR')`,
    [org, id, `e${String(next++).padStart(7, '0')}`],
  )
  await pool.query(
    `insert into ticket_type (id, org_id, event_id, name) values ($3, $1, $2, 'General')`,
    [org, id, `${id}-tt`],
  )
  await pool.query(
    `insert into "order" (id, org_id, event_id, person_id, total_cents, currency, status)
      values ($3, $1, $2, 'ada', 0, 'EUR', 'completed')`,
    [org, id, `${id}-order`],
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
        promoCodeId: null,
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

  it('of one Person and Attendee email may be live several times at one Event', async () => {
    const ada = { person_id: 'ada', attendee_name: 'Ada', attendee_email: 'ada@example.com' }
    await insertRegistration({ ...ada, status: 'pending' })
    await insertRegistration({ ...ada, status: 'active' })
    await insertRegistration({ ...ada, status: 'active' })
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

  it('is refused a look that is not one of the five', async () => {
    await expect(
      pool.query(`update ticket_type set look = 'silver' where id = 'tt'`),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('is free, at 0% VAT, version 0 and the Aurora look, unless set', async () => {
    const { rows } = await pool.query(
      `select price_cents, vat_rate_bp, version, look from ticket_type where id = 'tt'`,
    )
    // pg returns a bigint as text; Drizzle's `mode: 'number'` reads it as a number.
    expect(rows).toEqual([{ price_cents: '0', vat_rate_bp: 0, version: 0, look: 'aurora' }])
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

const agendaTables = {
  columns: [
    'agenda_session created_at timestamp with time zone not null default now()',
    'agenda_session day integer not null',
    "agenda_session description text not null default ''::text",
    'agenda_session ends_at time without time zone not null',
    'agenda_session event_id text not null',
    'agenda_session id text not null',
    'agenda_session org_id text not null',
    "agenda_session room text not null default ''::text",
    'agenda_session starts_at time without time zone not null',
    'agenda_session title text not null',
    'agenda_session updated_at timestamp with time zone not null default now()',
    'agenda_session version integer not null default 0',
    'event agenda_published_at timestamp with time zone null',
    "event_speaker bio text not null default ''::text",
    "event_speaker company text not null default ''::text",
    'event_speaker created_at timestamp with time zone not null default now()',
    'event_speaker event_id text not null',
    "event_speaker headline text not null default ''::text",
    'event_speaker id text not null',
    'event_speaker name text not null',
    'event_speaker org_id text not null',
    'event_speaker photo_key text null',
    'event_speaker position integer not null',
    'event_speaker speaker_id text not null',
    'event_speaker updated_at timestamp with time zone not null default now()',
    'event_speaker version integer not null default 0',
    'session_speaker created_at timestamp with time zone not null default now()',
    'session_speaker event_id text not null',
    'session_speaker event_speaker_id text not null',
    'session_speaker org_id text not null',
    'session_speaker position integer not null',
    'session_speaker session_id text not null',
    'session_speaker updated_at timestamp with time zone not null default now()',
  ],
  constraints: [
    'agenda_session CHECK (((day >= 0) AND (day <= 1000)))',
    'agenda_session CHECK ((ends_at <> starts_at))',
    'agenda_session FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'agenda_session FOREIGN KEY (org_id, event_id) REFERENCES event(org_id, id) ON DELETE CASCADE',
    'agenda_session PRIMARY KEY (id)',
    'agenda_session UNIQUE (org_id, event_id, id)',
    'event_speaker FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'event_speaker FOREIGN KEY (org_id, event_id) REFERENCES event(org_id, id) ON DELETE CASCADE',
    'event_speaker PRIMARY KEY (id)',
    'event_speaker UNIQUE (event_id, speaker_id)',
    'event_speaker UNIQUE (org_id, event_id, id)',
    'session_speaker FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'session_speaker FOREIGN KEY (org_id, event_id, event_speaker_id) REFERENCES event_speaker(org_id, event_id, id) ON DELETE CASCADE',
    'session_speaker FOREIGN KEY (org_id, event_id, session_id) REFERENCES agenda_session(org_id, event_id, id) ON DELETE CASCADE',
    'session_speaker PRIMARY KEY (session_id, event_speaker_id)',
  ],
  indexes: [
    'event_speaker USING btree (org_id, speaker_id)',
    'session_speaker USING btree (event_speaker_id)',
  ],
}

/** The whole of each of `tables`, plus the `added` columns and constraints of tables that already existed. */
async function describeTables(db: Db, tables: string[], added: string[]) {
  const columns = await db.$client.query<{ definition: string }>(
    `select concat_ws(' ', table_name, column_name, data_type,
      case is_nullable when 'YES' then 'null' else 'not null' end,
      'default ' || column_default) as definition
    from information_schema.columns
    where table_schema = 'public' and (table_name = any($1) or column_name = any($2))`,
    [tables, added],
  )
  const constraints = await db.$client.query<{ definition: string }>(
    `select conrelid::regclass || ' ' || pg_get_constraintdef(oid) as definition
    from pg_constraint
    where contype in ('p', 'u', 'f', 'c')
      and (conrelid = any($1::regclass[]) or conname = any($2))`,
    [tables, added],
  )
  const indexes = await db.$client.query<{ definition: string }>(
    `select indrelid::regclass || ' ' || substring(pg_get_indexdef(indexrelid) from 'USING.*') as definition
    from pg_index
    where (indrelid = any($1::regclass[]) or indexrelid::regclass::text = any($2))
      and not exists (select 1 from pg_constraint where conindid = indexrelid and contype in ('p', 'u'))`,
    [tables, added],
  )
  const definitions = (result: { rows: { definition: string }[] }) =>
    result.rows.map((row) => row.definition).sort()
  return {
    columns: definitions(columns),
    constraints: definitions(constraints),
    indexes: definitions(indexes),
  }
}

describe('Performers and Sessions', () => {
  it.each([
    ['an empty database', false],
    ['a database that already holds an Event', true],
  ])('get exactly their tables on %s', async (_case, seeded) => {
    const upgrade = await createEmptyTestDatabase()
    const db = createDb(upgrade.url)
    try {
      const agendaMigration = 24
      await applyMigrations(db, 0, agendaMigration)
      if (seeded) await db.$client.query(eventFixture)
      await applyMigrations(db, agendaMigration, agendaMigration + 1)

      expect(
        await describeTables(
          db,
          ['event_speaker', 'agenda_session', 'session_speaker'],
          ['agenda_published_at'],
        ),
      ).toEqual(agendaTables)
      const events = await db.$client.query(`select id, agenda_published_at from event`)
      expect(events.rows).toEqual(seeded ? [{ id: 'event', agenda_published_at: null }] : [])
    } finally {
      await db.$client.end()
      await upgrade.drop()
    }
  })

  it('keep every row, now a Speaker, when they are renamed from speakers', async () => {
    const upgrade = await createEmptyTestDatabase()
    const db = createDb(upgrade.url)
    try {
      const performersMigration = 29
      await applyMigrations(db, 0, performersMigration)
      await db.$client.query(eventFixture)
      await db.$client.query(`
        insert into event_speaker
          (id, org_id, event_id, speaker_id, name, headline, company, bio, photo_key, position, version)
          values
            ('ada-1', 'org', 'event', 'ada', 'Ada', 'Countess', 'Engines', 'Wrote it.',
              'events/event/speakers/ada', 1, 4),
            ('grace-1', 'org', 'event', 'grace', 'Grace', '', '', '', null, 0, 0);
        insert into agenda_session (id, org_id, event_id, title, day, starts_at, ends_at)
          values ('keynote', 'org', 'event', 'Keynote', 1, '10:00', '11:00');
        insert into session_speaker (org_id, event_id, session_id, event_speaker_id, position)
          values ('org', 'event', 'keynote', 'ada-1', 1), ('org', 'event', 'keynote', 'grace-1', 0);
      `)
      await applyMigrations(db, performersMigration, performersMigration + 1)

      const performers = await db.$client.query(
        `select id, performer_id, kind, name, headline, company, bio, photo_key, position, version
          from event_performer where org_id = 'org' order by position`,
      )
      expect(performers.rows).toEqual([
        {
          id: 'grace-1',
          performer_id: 'grace',
          kind: 'speaker',
          name: 'Grace',
          headline: '',
          company: '',
          bio: '',
          photo_key: null,
          position: 0,
          version: 0,
        },
        {
          id: 'ada-1',
          performer_id: 'ada',
          kind: 'speaker',
          name: 'Ada',
          headline: 'Countess',
          company: 'Engines',
          bio: 'Wrote it.',
          photo_key: 'events/event/speakers/ada',
          position: 1,
          version: 4,
        },
      ])
      const picked = await db.$client.query(
        `select session_id, event_performer_id from session_performer
          where org_id = 'org' order by position`,
      )
      expect(picked.rows).toEqual([
        { session_id: 'keynote', event_performer_id: 'grace-1' },
        { session_id: 'keynote', event_performer_id: 'ada-1' },
      ])
      const names = await db.$client.query<{ name: string }>(
        `select conname::text as name from pg_constraint
            where conrelid in ('event_performer'::regclass, 'session_performer'::regclass)
          union select indexrelid::regclass::text from pg_index
            where indrelid in ('event_performer'::regclass, 'session_performer'::regclass)`,
      )
      expect(names.rows.map(({ name }) => name).sort()).toEqual([
        'event_performer_event_id_performer_id_unique',
        'event_performer_kind',
        'event_performer_org_id_event_id_event_org_id_id_fk',
        'event_performer_org_id_event_id_id_unique',
        'event_performer_org_id_organization_id_fk',
        'event_performer_org_id_performer_id_idx',
        'event_performer_pkey',
        'session_performer_event_performer_id_idx',
        'session_performer_org_id_event_id_event_performer_id_fk',
        'session_performer_org_id_event_id_session_id_fk',
        'session_performer_org_id_organization_id_fk',
        'session_performer_session_id_event_performer_id_pk',
      ])
    } finally {
      await db.$client.end()
      await upgrade.drop()
    }
  })

  const insertPerformer = (id: string, eventId: string, performerId = id) =>
    pool.query(
      `insert into event_performer (id, org_id, event_id, performer_id, name, position)
        values ($1, 'org', $2, $3, 'Grace', 0)`,
      [id, eventId, performerId],
    )
  const insertSession = (id: string, { day = 1, startsAt = '10:00', endsAt = '11:00' } = {}) =>
    pool.query(
      `insert into agenda_session (id, org_id, event_id, title, day, starts_at, ends_at)
        values ($1, 'org', 'event', 'Keynote', $2, $3, $4)`,
      [id, day, startsAt, endsAt],
    )
  const assignPerformer = (sessionId: string, eventPerformerId: string, eventId = 'event') =>
    pool.query(
      `insert into session_performer (org_id, event_id, session_id, event_performer_id, position)
        values ('org', $3, $1, $2, 0)`,
      [sessionId, eventPerformerId, eventId],
    )

  beforeAll(async () => {
    await pool.query(`
      insert into organization (id, name, slug, support_email)
        values ('other-org', 'Other', 'other', 'help@other.example');
      insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code, currency)
        values
          ('event-2', 'org', 'Meetup', '2026-08-01T10:00Z', '2026-08-01T18:00Z',
            'Europe/Athens', 'https://example.com/join', 'efgh2345', 'EUR'),
          ('other-event', 'other-org', 'Expo', '2026-08-01T10:00Z', '2026-08-01T18:00Z',
            'Europe/Athens', 'https://example.com/join', 'jkmn2345', 'EUR');
      insert into event_performer (id, org_id, event_id, performer_id, name, position)
        values ('other-org-performer', 'other-org', 'other-event', 'linus', 'Linus', 0);
    `)
  })

  it('refuse a Session a Performer from another Event', async () => {
    await insertSession('session-own')
    await insertPerformer('own-performer', 'event')
    await insertPerformer('event-2-performer', 'event-2')

    for (const performer of ['event-2-performer', 'other-org-performer']) {
      await expect(assignPerformer('session-own', performer)).rejects.toMatchObject({
        code: '23503',
        constraint: 'session_performer_org_id_event_id_event_performer_id_fk',
      })
    }
    await expect(
      assignPerformer('session-own', 'event-2-performer', 'event-2'),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'session_performer_org_id_event_id_session_id_fk',
    })
    await expect(assignPerformer('session-own', 'own-performer')).resolves.toBeDefined()
  })

  it('allow one human on two Events but not twice on one', async () => {
    await insertPerformer('hopper-1', 'event', 'hopper')
    await expect(insertPerformer('hopper-2', 'event', 'hopper')).rejects.toMatchObject({
      code: '23505',
      constraint: 'event_performer_event_id_performer_id_unique',
    })
    await expect(insertPerformer('hopper-3', 'event-2', 'hopper')).resolves.toBeDefined()
  })

  it.each([
    ['a day below 0', { day: -1 }, 'agenda_session_day'],
    ['a day over 1000', { day: 1001 }, 'agenda_session_day'],
    ['equal start and end times', { endsAt: '10:00' }, 'agenda_session_ends_at'],
  ])('refuse a Session with %s', async (_case, values, constraint) => {
    await expect(insertSession(`session-${next++}`, values)).rejects.toMatchObject({
      code: '23514',
      constraint,
    })
  })

  it.each([
    ['on Day 0', { day: 0 }],
    ['on Day 1000', { day: 1000 }],
    ['that ends the next day', { startsAt: '22:00', endsAt: '01:00' }],
  ])('allow a Session %s', async (_case, values) => {
    await expect(insertSession(`session-${next++}`, values)).resolves.toBeDefined()
  })

  it('keep the Session when one of its Performers is deleted', async () => {
    await insertSession('panel')
    await insertPerformer('leaving', 'event')
    await insertPerformer('staying', 'event')
    await assignPerformer('panel', 'leaving')
    await assignPerformer('panel', 'staying')

    await pool.query(`delete from event_performer where org_id = 'org' and id = 'leaving'`)

    const { rows } = await pool.query(`
      select s.id, ss.event_performer_id from agenda_session s
      left join session_performer ss on ss.session_id = s.id
      where s.org_id = 'org' and s.id = 'panel'
    `)
    expect(rows).toEqual([{ id: 'panel', event_performer_id: 'staying' }])
  })
})

const questionTables = {
  columns: [
    'event details_close_days_before integer null',
    'registration_answer choice_id text null',
    'registration_answer created_at timestamp with time zone not null default now()',
    'registration_answer event_id text not null',
    'registration_answer id text not null',
    'registration_answer org_id text not null',
    'registration_answer question_id text not null',
    'registration_answer registration_id text not null',
    'registration_answer text text null',
    'registration_answer updated_at timestamp with time zone not null default now()',
    'registration_question created_at timestamp with time zone not null default now()',
    'registration_question event_id text not null',
    'registration_question id text not null',
    'registration_question label text not null',
    'registration_question org_id text not null',
    'registration_question position integer not null',
    'registration_question preset text null',
    'registration_question required_since timestamp with time zone null',
    'registration_question type text not null',
    'registration_question updated_at timestamp with time zone not null default now()',
    'registration_question version integer not null default 0',
    'registration_question_choice created_at timestamp with time zone not null default now()',
    'registration_question_choice event_id text not null',
    'registration_question_choice id text not null',
    'registration_question_choice label text not null',
    'registration_question_choice org_id text not null',
    'registration_question_choice position integer not null',
    'registration_question_choice question_id text not null',
    'registration_question_choice updated_at timestamp with time zone not null default now()',
  ],
  constraints: [
    'event CHECK (((details_close_days_before >= 1) AND (details_close_days_before <= 90)))',
    'registration UNIQUE (org_id, event_id, id)',
    "registration_answer CHECK (((num_nonnulls(choice_id, text) = 1) AND (text IS DISTINCT FROM ''::text)))",
    'registration_answer FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'registration_answer FOREIGN KEY (org_id, event_id, question_id) REFERENCES registration_question(org_id, event_id, id) ON DELETE CASCADE',
    'registration_answer FOREIGN KEY (org_id, event_id, question_id, choice_id) REFERENCES registration_question_choice(org_id, event_id, question_id, id)',
    'registration_answer FOREIGN KEY (org_id, event_id, registration_id) REFERENCES registration(org_id, event_id, id) ON DELETE CASCADE',
    'registration_answer PRIMARY KEY (id)',
    'registration_answer UNIQUE NULLS NOT DISTINCT (registration_id, question_id, choice_id)',
    "registration_question CHECK ((preset = ANY (ARRAY['company'::text, 'job_title'::text, 'dietary'::text, 'accessibility'::text])))",
    "registration_question CHECK ((type = ANY (ARRAY['short_text'::text, 'pick_one'::text, 'pick_several'::text])))",
    'registration_question FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'registration_question FOREIGN KEY (org_id, event_id) REFERENCES event(org_id, id) ON DELETE CASCADE',
    'registration_question PRIMARY KEY (id)',
    'registration_question UNIQUE (event_id, preset)',
    'registration_question UNIQUE (org_id, event_id, id)',
    'registration_question_choice FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'registration_question_choice FOREIGN KEY (org_id, event_id, question_id) REFERENCES registration_question(org_id, event_id, id) ON DELETE CASCADE',
    'registration_question_choice PRIMARY KEY (id)',
    'registration_question_choice UNIQUE (org_id, event_id, question_id, id)',
  ],
  indexes: ['registration_answer USING btree (question_id, choice_id)'],
}

describe('Registration questions', () => {
  it('get exactly their tables on a database that already holds a Registration', async () => {
    const upgrade = await createEmptyTestDatabase()
    const db = createDb(upgrade.url)
    try {
      const questionMigration = 27
      await applyMigrations(db, 0, questionMigration)
      await db.$client.query(eventFixture)
      await db.$client.query(`
        insert into registration (id, org_id, event_id, ticket_type_id, order_id, price_cents, vat_rate_bp, vat_amount_cents)
        values ('old', 'org', 'event', 'tt', 'order', 0, 0, 0)
      `)
      await applyMigrations(db, questionMigration, questionMigration + 1)

      expect(
        await describeTables(
          db,
          ['registration_question', 'registration_question_choice', 'registration_answer'],
          [
            'details_close_days_before',
            'event_details_close_days_before',
            'registration_org_id_event_id_id_unique',
          ],
        ),
      ).toEqual(questionTables)
      const { rows } = await db.$client.query(`
        select r.id, e.details_close_days_before from registration r join event e on e.id = r.event_id
      `)
      expect(rows).toEqual([{ id: 'old', details_close_days_before: null }])
    } finally {
      await db.$client.end()
      await upgrade.drop()
    }
  })

  /**
   * An Event with a ticket `<id>-ticket`, a short text question `<id>-text` and a
   * pick several `<id>-pick` with the choices `<id>-a` and `<id>-b`.
   */
  async function insertEventWithQuestions(id: string, orgId = 'org') {
    const values = (...suffixes: string[]) => [orgId, id, ...suffixes.map((s) => `${id}-${s}`)]
    await insertEvent(id, orgId)
    await pool.query(
      `insert into registration
        (org_id, event_id, id, ticket_type_id, order_id, price_cents, vat_rate_bp, vat_amount_cents)
        values ($1, $2, $3, $4, $5, 0, 0, 0)`,
      values('ticket', 'tt', 'order'),
    )
    await pool.query(
      `insert into registration_question (org_id, event_id, id, label, type, position)
        values ($1, $2, $3, 'Allergies', 'short_text', 0), ($1, $2, $4, 'Workshops', 'pick_several', 1)`,
      values('text', 'pick'),
    )
    await pool.query(
      `insert into registration_question_choice (org_id, event_id, question_id, id, label, position)
        values ($1, $2, $3, $4, 'Morning', 0), ($1, $2, $3, $5, 'Afternoon', 1)`,
      values('pick', 'a', 'b'),
    )
  }

  interface Answer {
    org?: string
    event?: string
    ticket?: string
    question: string
    choice?: string
    text?: string
  }

  function insertAnswer({ org = 'org', event = 'asks', ...answer }: Answer) {
    return pool.query(
      `insert into registration_answer (id, org_id, event_id, registration_id, question_id, choice_id, text)
        values ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `answer-${next++}`,
        org,
        event,
        answer.ticket ?? `${event}-ticket`,
        answer.question,
        answer.choice ?? null,
        answer.text ?? null,
      ],
    )
  }

  async function questionIdsIn(
    table: 'registration_question_choice' | 'registration_answer',
    eventId: string,
  ) {
    const { rows } = await pool.query<{ question_id: string }>(
      `select question_id from ${table} where event_id = $1 order by question_id`,
      [eventId],
    )
    return rows.map((row) => row.question_id)
  }

  beforeAll(async () => {
    await insertEventWithQuestions('asks')
    await insertEventWithQuestions('sibling')
    await insertEventWithQuestions('foreign', 'rival')
  })

  it('take several choices from one ticket but each only once, and one text', async () => {
    await insertEventWithQuestions('once')
    const pick = (choice: string) =>
      insertAnswer({ event: 'once', question: 'once-pick', choice: `once-${choice}` })
    const write = (text: string) => insertAnswer({ event: 'once', question: 'once-text', text })
    await pick('a')
    await pick('b')
    await write('Nuts')

    for (const again of [() => pick('a'), () => write('Shellfish')]) {
      await expect(again()).rejects.toMatchObject({
        code: '23505',
        constraint: 'registration_answer_registration_question_choice_unique',
      })
    }
  })

  it.each<[string, Pick<Answer, 'choice' | 'text'>]>([
    ['both a choice and a text', { choice: 'asks-a', text: 'Morning' }],
    ['neither a choice nor a text', {}],
    ['an empty text', { text: '' }],
    ['a choice and an empty text', { choice: 'asks-a', text: '' }],
  ])('refuse an answer with %s', async (_case, values) => {
    await expect(insertAnswer({ question: 'asks-pick', ...values })).rejects.toMatchObject({
      code: '23514',
      constraint: 'registration_answer_choice_or_text',
    })
  })

  it.each<[string, Answer, string]>([
    [
      'a ticket of another Event',
      { ticket: 'sibling-ticket', question: 'asks-text', text: 'x' },
      'registration_id',
    ],
    [
      'a ticket of another Org',
      { ticket: 'foreign-ticket', question: 'asks-text', text: 'x' },
      'registration_id',
    ],
    ['a question of another Event', { question: 'sibling-text', text: 'x' }, 'question_id'],
    ['a question of another Org', { question: 'foreign-text', text: 'x' }, 'question_id'],
    [
      'a choice of another Event',
      { question: 'asks-pick', choice: 'sibling-a' },
      'question_id_choice_id',
    ],
    [
      'a choice of another Org',
      { question: 'asks-pick', choice: 'foreign-a' },
      'question_id_choice_id',
    ],
    [
      'a choice of another question',
      { question: 'asks-text', choice: 'asks-a' },
      'question_id_choice_id',
    ],
  ])('refuse an answer pointing at %s', async (_case, answer, columns) => {
    await expect(insertAnswer(answer)).rejects.toMatchObject({
      code: '23503',
      constraint: `registration_answer_org_id_event_id_${columns}_fk`,
    })
  })

  it('refuse an answer filed under another Org than its ticket’s', async () => {
    await expect(
      insertAnswer({ org: 'rival', question: 'asks-text', text: 'x' }),
    ).rejects.toMatchObject({ code: '23503' })
  })

  it('keep a picked choice until their whole question goes, with its choices and answers', async () => {
    await insertEventWithQuestions('removal')
    await insertAnswer({ event: 'removal', question: 'removal-pick', choice: 'removal-a' })
    await insertAnswer({ event: 'removal', question: 'removal-text', text: 'Nuts' })
    const deleteChoice = (id: string) =>
      pool.query(`delete from registration_question_choice where org_id = 'org' and id = $1`, [id])

    await expect(deleteChoice('removal-a')).rejects.toMatchObject({
      code: '23503',
      constraint: 'registration_answer_org_id_event_id_question_id_choice_id_fk',
    })
    await deleteChoice('removal-b')
    expect(await questionIdsIn('registration_question_choice', 'removal')).toEqual(['removal-pick'])

    await pool.query(
      `delete from registration_question where org_id = 'org' and id = 'removal-pick'`,
    )
    expect(await questionIdsIn('registration_question_choice', 'removal')).toEqual([])
    expect(await questionIdsIn('registration_answer', 'removal')).toEqual(['removal-text'])
  })

  it.each([
    ['ticket', 'registration', 'gone-1', 'gone-1-ticket'],
    ['Event', 'event', 'gone-2', 'gone-2'],
    ['Org', 'organization', 'gone-3', 'gone-3-org'],
  ])('lose their answers when the %s is deleted', async (_case, table, event, id) => {
    const org = `${event}-org`
    await insertEventWithQuestions(event, org)
    await insertAnswer({ org, event, question: `${event}-pick`, choice: `${event}-a` })
    await insertAnswer({ org, event, question: `${event}-text`, text: 'Nuts' })

    await pool.query(`delete from ${table} where id = $1`, [id])

    expect(await questionIdsIn('registration_answer', event)).toEqual([])
  })

  const insertQuestion = (values: { event?: string; type?: string; preset?: string | null }) =>
    pool.query(
      `insert into registration_question (id, org_id, event_id, label, type, preset, position)
        values ($1, 'org', $2, 'Company', $3, $4, 0)`,
      [
        `question-${next++}`,
        values.event ?? 'asks',
        values.type ?? 'short_text',
        values.preset ?? null,
      ],
    )

  it('allow a ready-made question once per Event, and any number of the organizer’s own', async () => {
    await insertQuestion({ preset: 'company' })
    await expect(insertQuestion({ preset: 'company' })).rejects.toMatchObject({
      code: '23505',
      constraint: 'registration_question_event_id_preset_unique',
    })
    await insertQuestion({ preset: 'company', event: 'sibling' })
    await insertQuestion({ preset: null })
    await insertQuestion({ preset: null })
  })

  it.each([
    ['type', { type: 'long_text' }, 'registration_question_type'],
    ['preset', { preset: 'age' }, 'registration_question_preset'],
  ])('refuse an unknown %s', async (_case, values, constraint) => {
    await expect(insertQuestion(values)).rejects.toMatchObject({ code: '23514', constraint })
  })

  const setClosingDays = (days: number | null) =>
    pool.query(
      `update event set details_close_days_before = $1 where org_id = 'org' and id = 'asks'`,
      [days],
    )

  it.each([null, 1, 90])('may close details %s days before the Event', async (days) => {
    await expect(setClosingDays(days)).resolves.toMatchObject({ rowCount: 1 })
  })

  it.each([0, 91])('can’t close details %i days before the Event', async (days) => {
    await expect(setClosingDays(days)).rejects.toMatchObject({
      code: '23514',
      constraint: 'event_details_close_days_before',
    })
  })
})

const promoCodeTables = {
  columns: [
    'promo_code code text not null',
    'promo_code created_at timestamp with time zone not null default now()',
    'promo_code discount_bp integer null',
    'promo_code discount_cents bigint null',
    'promo_code ends_at timestamp with time zone null',
    'promo_code event_id text not null',
    'promo_code id text not null',
    'promo_code max_tickets integer null',
    'promo_code org_id text not null',
    'promo_code starts_at timestamp with time zone null',
    'promo_code turned_off_at timestamp with time zone null',
    'promo_code updated_at timestamp with time zone not null default now()',
    'promo_code version integer not null default 0',
    'promo_code_ticket_type event_id text not null',
    'promo_code_ticket_type org_id text not null',
    'promo_code_ticket_type promo_code_id text not null',
    'promo_code_ticket_type ticket_type_id text not null',
    'registration promo_code_id text null',
  ],
  constraints: [
    "promo_code CHECK ((code ~ '^[A-Z0-9_-]{2,40}$'::text))",
    'promo_code CHECK ((discount_cents > 0))',
    'promo_code CHECK ((ends_at > starts_at))',
    'promo_code CHECK ((max_tickets > 0))',
    'promo_code CHECK ((num_nonnulls(discount_bp, discount_cents) <= 1))',
    'promo_code CHECK (((discount_bp >= 1) AND (discount_bp <= 10000)))',
    'promo_code FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'promo_code FOREIGN KEY (org_id, event_id) REFERENCES event(org_id, id) ON DELETE CASCADE',
    'promo_code PRIMARY KEY (id)',
    'promo_code UNIQUE (event_id, code)',
    'promo_code UNIQUE (org_id, event_id, id)',
    'promo_code_ticket_type FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'promo_code_ticket_type FOREIGN KEY (org_id, event_id, promo_code_id) REFERENCES promo_code(org_id, event_id, id) ON DELETE CASCADE',
    'promo_code_ticket_type FOREIGN KEY (org_id, event_id, ticket_type_id) REFERENCES ticket_type(org_id, event_id, id) DEFERRABLE INITIALLY DEFERRED',
    'promo_code_ticket_type PRIMARY KEY (promo_code_id, ticket_type_id)',
    'registration FOREIGN KEY (org_id, event_id, promo_code_id) REFERENCES promo_code(org_id, event_id, id)',
  ].sort(),
  indexes: ['registration USING btree (promo_code_id) WHERE (promo_code_id IS NOT NULL)'],
}

describe('Promo codes', () => {
  it('get exactly their tables on a database that already holds a Registration', async () => {
    const upgrade = await createEmptyTestDatabase()
    const db = createDb(upgrade.url)
    try {
      const promoCodeMigration = 28
      await applyMigrations(db, 0, promoCodeMigration)
      await db.$client.query(eventFixture)
      await db.$client.query(`
        insert into registration (id, org_id, event_id, ticket_type_id, order_id, price_cents, vat_rate_bp, vat_amount_cents)
        values ('old', 'org', 'event', 'tt', 'order', 0, 0, 0)
      `)
      await applyMigrations(db, promoCodeMigration, promoCodeMigration + 1)

      expect(
        await describeTables(
          db,
          ['promo_code', 'promo_code_ticket_type'],
          [
            'promo_code_id',
            'registration_org_id_event_id_promo_code_id_fk',
            'registration_promo_code_id_idx',
          ],
        ),
      ).toEqual(promoCodeTables)
      const { rows } = await db.$client.query(`select id, promo_code_id from registration`)
      expect(rows).toEqual([{ id: 'old', promo_code_id: null }])
    } finally {
      await db.$client.end()
      await upgrade.drop()
    }
  })

  interface PromoCode {
    id?: string
    event?: string
    org?: string
    code?: string
    discount_bp?: number
    discount_cents?: number
    max_tickets?: number
    starts_at?: string
    ends_at?: string
  }

  function insertCode({ id = `code-${next++}`, event = 'promo', ...values }: PromoCode) {
    return pool.query(
      `insert into promo_code
        (id, org_id, event_id, code, discount_bp, discount_cents, max_tickets, starts_at, ends_at)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        values.org ?? 'promo-org',
        event,
        values.code ?? `CODE${next++}`,
        values.discount_bp ?? null,
        values.discount_cents ?? null,
        values.max_tickets ?? null,
        values.starts_at ?? null,
        values.ends_at ?? null,
      ],
    )
  }

  const limitCode = (code: string, ticketType: string, event = 'promo', org = 'promo-org') =>
    pool.query(
      `insert into promo_code_ticket_type (org_id, event_id, promo_code_id, ticket_type_id)
        values ($1, $2, $3, $4)`,
      [org, event, code, ticketType],
    )

  const sellWithCode = (code: string, event = 'promo', org = 'promo-org') =>
    pool.query(
      `insert into registration
        (id, org_id, event_id, ticket_type_id, order_id, promo_code_id, price_cents, vat_rate_bp, vat_amount_cents)
        values ($1, $2, $3, $4, $5, $6, 0, 0, 0)`,
      [`reg-${next++}`, org, event, `${event}-tt`, `${event}-order`, code],
    )

  beforeAll(async () => {
    await insertEvent('promo')
    await insertEvent('promo-sibling', 'promo-org')
    await insertEvent('promo-foreign')
    await insertCode({ id: 'own' })
    await insertCode({ id: 'sibling', event: 'promo-sibling' })
    await insertCode({ id: 'foreign', event: 'promo-foreign', org: 'promo-foreign-org' })
  })

  it.each<[string, PromoCode, string]>([
    ['two discounts', { discount_bp: 1000, discount_cents: 500 }, 'one_discount'],
    ['0% off', { discount_bp: 0 }, 'discount_bp'],
    ['over 100% off', { discount_bp: 10001 }, 'discount_bp'],
    ['a fixed discount of 0', { discount_cents: 0 }, 'discount_cents'],
    ['a limit of 0 tickets', { max_tickets: 0 }, 'max_tickets'],
    [
      'an end at its start',
      { starts_at: '2026-06-01T10:00Z', ends_at: '2026-06-01T10:00Z' },
      'ends_after_start',
    ],
    [
      'an end before its start',
      { starts_at: '2026-06-01T10:00Z', ends_at: '2026-06-01T09:00Z' },
      'ends_after_start',
    ],
    ['lower-case text', { code: 'maria' }, 'code'],
    ['text with a space', { code: 'MARIA 10' }, 'code'],
    ['text with a line break', { code: 'MARIA\n' }, 'code'],
    ['1 character', { code: 'M' }, 'code'],
    ['41 characters', { code: 'M'.repeat(41) }, 'code'],
  ])('refuse %s', async (_case, values, constraint) => {
    await expect(insertCode(values)).rejects.toMatchObject({
      code: '23514',
      constraint: `promo_code_${constraint}`,
    })
  })

  it.each<[string, PromoCode]>([
    ['no discount and no limits', {}],
    ['0.01% off', { discount_bp: 1 }],
    ['100% off', { discount_bp: 10000 }],
    ['a fixed discount of 0.01', { discount_cents: 1 }],
    ['a limit of 1 ticket', { max_tickets: 1 }],
    ['only an end', { ends_at: '2026-06-01T10:00Z' }],
    ['2 characters', { code: '-_' }],
    ['40 characters', { code: 'M'.repeat(40) }],
  ])('allow %s', async (_case, values) => {
    await expect(insertCode(values)).resolves.toBeDefined()
  })

  it('refuse the same text twice in one Event but not on two', async () => {
    await insertCode({ code: 'TWICE' })
    await expect(insertCode({ code: 'TWICE' })).rejects.toMatchObject({
      code: '23505',
      constraint: 'promo_code_event_id_code_unique',
    })
    await expect(insertCode({ code: 'TWICE', event: 'promo-sibling' })).resolves.toBeDefined()
  })

  it.each([
    'promo-sibling-tt',
    'promo-foreign-tt',
  ])('can’t be limited to a Ticket Type of another Event or Org (%s)', async (ticketType) => {
    await expect(limitCode('own', ticketType)).rejects.toMatchObject({
      code: '23503',
      constraint: 'promo_code_ticket_type_org_id_event_id_ticket_type_id_fk',
    })
  })

  it.each([
    'sibling',
    'foreign',
  ])('of another Event or Org can’t limit a Ticket Type or be on a Registration (%s)', async (code) => {
    await expect(limitCode(code, 'promo-tt')).rejects.toMatchObject({
      code: '23503',
      constraint: 'promo_code_ticket_type_org_id_event_id_promo_code_id_fk',
    })
    await expect(sellWithCode(code)).rejects.toMatchObject({
      code: '23503',
      constraint: 'registration_org_id_event_id_promo_code_id_fk',
    })
  })

  it('keep a Ticket Type they are limited to until the code goes', async () => {
    await insertEvent('limited', 'promo-org')
    await insertCode({ id: 'limited-code', event: 'limited' })
    await limitCode('limited-code', 'limited-tt', 'limited')
    const deleteTicketType = () =>
      pool.query(`delete from ticket_type where org_id = 'promo-org' and id = 'limited-tt'`)

    await expect(deleteTicketType()).rejects.toMatchObject({
      code: '23503',
      constraint: 'promo_code_ticket_type_org_id_event_id_ticket_type_id_fk',
    })
    await pool.query(`delete from promo_code where org_id = 'promo-org' and id = 'limited-code'`)
    await expect(deleteTicketType()).resolves.toMatchObject({ rowCount: 1 })
  })

  it('stay while a Registration carries them', async () => {
    await insertCode({ id: 'sold' })
    await sellWithCode('sold')

    await expect(
      pool.query(`delete from promo_code where org_id = 'promo-org' and id = 'sold'`),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'registration_org_id_event_id_promo_code_id_fk',
    })
  })

  it.each([
    ['Event', 'event', 'promo-gone-1', 'promo-gone-1'],
    ['Org', 'organization', 'promo-gone-2', 'promo-gone-2-org'],
  ])('go with their %s, limited and sold ones included', async (_case, table, event, id) => {
    const org = `${event}-org`
    const code = `${event}-code`
    await insertEvent(event)
    await insertCode({ id: code, event, org })
    await limitCode(code, `${event}-tt`, event, org)
    await sellWithCode(code, event, org)

    await pool.query(`delete from ${table} where id = $1`, [id])

    const { rows } = await pool.query(
      `select id from promo_code where event_id = $1
        union all select promo_code_id from promo_code_ticket_type where event_id = $1
        union all select id from registration where event_id = $1`,
      [event],
    )
    expect(rows).toEqual([])
  })

  it('bump their version on every update', async () => {
    const db = createDb(database.url)
    try {
      const [created] = await db
        .insert(promoCode)
        .values({
          id: 'versioned',
          organizationId: 'promo-org',
          eventId: 'promo',
          code: 'VERSIONED',
        })
        .returning({ version: promoCode.version })
      const [updated] = await db
        .update(promoCode)
        .set({ maxTickets: 5 })
        .where(eq(promoCode.id, 'versioned'))
        .returning({ version: promoCode.version })
      expect([created, updated]).toEqual([{ version: 0 }, { version: 1 }])
    } finally {
      await db.$client.end()
    }
  })
})

const admissionTables = {
  columns: [
    "agenda_session entry text not null default 'chosen'::text",
    'agenda_session places integer null',
    'session_place checked_in_at timestamp with time zone null',
    'session_place created_at timestamp with time zone not null default now()',
    'session_place event_id text not null',
    'session_place org_id text not null',
    'session_place registration_id text not null',
    'session_place session_id text not null',
    'session_place updated_at timestamp with time zone not null default now()',
    "ticket_type admits text not null default 'event'::text",
    'ticket_type sales_end_at timestamp with time zone null',
    'ticket_type sales_start_at timestamp with time zone null',
    'ticket_type session_count integer null',
    "ticket_type session_scope text not null default 'any'::text",
    'ticket_type_day day integer not null',
    'ticket_type_day event_id text not null',
    'ticket_type_day org_id text not null',
    'ticket_type_day ticket_type_id text not null',
    'ticket_type_session event_id text not null',
    'ticket_type_session org_id text not null',
    'ticket_type_session session_id text not null',
    'ticket_type_session ticket_type_id text not null',
  ],
  constraints: [
    'session_place FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'session_place FOREIGN KEY (org_id, event_id, registration_id) REFERENCES registration(org_id, event_id, id) ON DELETE CASCADE',
    'session_place FOREIGN KEY (org_id, event_id, session_id) REFERENCES agenda_session(org_id, event_id, id) ON DELETE CASCADE',
    'session_place PRIMARY KEY (registration_id, session_id)',
    'ticket_type_day CHECK (((day >= 0) AND (day <= 1000)))',
    'ticket_type_day FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'ticket_type_day FOREIGN KEY (org_id, event_id, ticket_type_id) REFERENCES ticket_type(org_id, event_id, id) ON DELETE CASCADE',
    'ticket_type_day PRIMARY KEY (ticket_type_id, day)',
    'ticket_type_session FOREIGN KEY (org_id) REFERENCES organization(id) ON DELETE CASCADE',
    'ticket_type_session FOREIGN KEY (org_id, event_id, session_id) REFERENCES agenda_session(org_id, event_id, id) ON DELETE CASCADE',
    'ticket_type_session FOREIGN KEY (org_id, event_id, ticket_type_id) REFERENCES ticket_type(org_id, event_id, id) ON DELETE CASCADE',
    'ticket_type_session PRIMARY KEY (ticket_type_id, session_id)',
  ],
  indexes: [
    "registration USING btree (event_id, attendee_email) WHERE (status = ANY (ARRAY['pending'::text, 'active'::text]))",
    "registration USING btree (event_id, person_id) WHERE (status = ANY (ARRAY['pending'::text, 'active'::text]))",
    'session_place USING btree (session_id)',
    'ticket_type_session USING btree (session_id)',
  ],
}

describe('What a ticket admits to', () => {
  it('gets exactly its tables on a database that already sold tickets, which stay for the whole Event', async () => {
    const upgrade = await createEmptyTestDatabase()
    const db = createDb(upgrade.url)
    try {
      const admissionMigration = 30
      await applyMigrations(db, 0, admissionMigration)
      await db.$client.query(eventFixture)
      await db.$client.query(`
        insert into registration (id, org_id, event_id, ticket_type_id, order_id, price_cents, vat_rate_bp, vat_amount_cents)
          values ('old', 'org', 'event', 'tt', 'order', 0, 0, 0);
        insert into agenda_session (id, org_id, event_id, title, day, starts_at, ends_at)
          values ('keynote', 'org', 'event', 'Keynote', 1, '10:00', '11:00');
      `)
      await applyMigrations(db, admissionMigration, admissionMigration + 1)

      expect(
        await describeTables(
          db,
          ['ticket_type_day', 'ticket_type_session', 'session_place'],
          [
            'admits',
            'session_count',
            'session_scope',
            'sales_start_at',
            'sales_end_at',
            'entry',
            'places',
            'registration_event_id_person_id_active_idx',
            'registration_event_id_attendee_email_active_idx',
          ],
        ),
      ).toEqual(admissionTables)
      const { rows } = await db.$client.query(`
        select r.id, admits, session_count, session_scope, sales_start_at, sales_end_at, entry, places
          from registration r join ticket_type t on t.id = r.ticket_type_id
          join agenda_session s on s.event_id = r.event_id
      `)
      expect(rows).toEqual([
        {
          id: 'old',
          admits: 'event',
          session_count: null,
          session_scope: 'any',
          sales_start_at: null,
          sales_end_at: null,
          entry: 'chosen',
          places: null,
        },
      ])
    } finally {
      await db.$client.end()
      await upgrade.drop()
    }
  })

  interface Sale {
    admits?: string
    count?: number
    scope?: string
    start?: string
    end?: string
  }

  const setSale = ({ admits = 'event', count, scope = 'any', start, end }: Sale) =>
    pool.query(
      `update ticket_type set admits = $1, session_count = $2, session_scope = $3,
        sales_start_at = $4, sales_end_at = $5 where org_id = 'org' and id = 'admits-tt'`,
      [admits, count ?? null, scope, start ?? null, end ?? null],
    )

  /** An Event with a Ticket Type, a ticket `<id>-ticket` and a Session `<id>-session`. */
  async function insertEventWithSession(id: string, org = 'org') {
    await insertEvent(id, org)
    await pool.query(
      `insert into registration
        (org_id, event_id, id, ticket_type_id, order_id, price_cents, vat_rate_bp, vat_amount_cents)
        values ($1, $2, $3, $4, $5, 0, 0, 0)`,
      [org, id, `${id}-ticket`, `${id}-tt`, `${id}-order`],
    )
    await pool.query(
      `insert into agenda_session (org_id, event_id, id, title, day, starts_at, ends_at, places)
        values ($1, $2, $3, 'Workshop', 1, '10:00', '11:00', 24)`,
      [org, id, `${id}-session`],
    )
  }

  const addDay = (org: string, event: string, ticketType: string, day = 1) =>
    pool.query(
      `insert into ticket_type_day (org_id, event_id, ticket_type_id, day) values ($1, $2, $3, $4)`,
      [org, event, ticketType, day],
    )
  const listSession = (org: string, event: string, ticketType: string, session: string) =>
    pool.query(
      `insert into ticket_type_session (org_id, event_id, ticket_type_id, session_id)
        values ($1, $2, $3, $4)`,
      [org, event, ticketType, session],
    )
  const givePlace = (org: string, event: string, ticket: string, session: string) =>
    pool.query(
      `insert into session_place (org_id, event_id, registration_id, session_id)
        values ($1, $2, $3, $4)`,
      [org, event, ticket, session],
    )

  /** Which of the Event's days, listed Sessions and places are left. */
  async function admissionOf(event: string) {
    const { rows } = await pool.query<{ row: string }>(
      `select 'day' as row from ticket_type_day where event_id = $1
        union all select 'listed' from ticket_type_session where event_id = $1
        union all select 'place' from session_place where event_id = $1`,
      [event],
    )
    return rows.map(({ row }) => row).sort()
  }

  beforeAll(async () => {
    await insertEventWithSession('admits')
    await insertEventWithSession('admits-sibling')
    await insertEventWithSession('admits-foreign', 'admits-rival')
  })

  it.each<[string, Sale, string]>([
    ['an unknown kind', { admits: 'weekend' }, 'admits'],
    ['an unknown scope', { scope: 'some' }, 'session_scope'],
    ['a number of Sessions for the whole Event', { count: 3 }, 'session_count'],
    ['a number of Sessions for days', { admits: 'days', count: 3 }, 'session_count'],
    ['Sessions without their number', { admits: 'sessions' }, 'session_count'],
    ['0 Sessions', { admits: 'sessions', count: 0 }, 'session_count'],
    ['21 Sessions', { admits: 'sessions', count: 21 }, 'session_count'],
    [
      'an end of sales at their start',
      { start: '2026-06-01T10:00Z', end: '2026-06-01T10:00Z' },
      'sales_end_after_start',
    ],
    [
      'an end of sales before their start',
      { start: '2026-06-01T10:00Z', end: '2026-06-01T09:00Z' },
      'sales_end_after_start',
    ],
  ])('refuses %s', async (_case, sale, constraint) => {
    await expect(setSale(sale)).rejects.toMatchObject({
      code: '23514',
      constraint: `ticket_type_${constraint}`,
    })
  })

  it.each<[string, Sale]>([
    ['days', { admits: 'days' }],
    ['1 Session', { admits: 'sessions', count: 1 }],
    ['20 listed Sessions', { admits: 'sessions', count: 20, scope: 'listed' }],
    ['only a start of sales', { start: '2026-06-01T10:00Z' }],
    ['only an end of sales', { end: '2026-06-01T10:00Z' }],
    ['a sale period', { start: '2026-06-01T10:00Z', end: '2026-06-01T10:01Z' }],
  ])('allows %s', async (_case, sale) => {
    await expect(setSale(sale)).resolves.toMatchObject({ rowCount: 1 })
  })

  const setEntry = (entry: string, places: number | null, session = 'admits-session') =>
    pool.query(
      `update agenda_session set entry = $1, places = $2 where org_id = 'org' and id = $3`,
      [entry, places, session],
    )

  it.each<[string, string, number | null, string]>([
    ['0 places', 'chosen', 0, 'places'],
    ['fewer than 0 places', 'chosen', -1, 'places'],
    ['places while it is open', 'open', 24, 'open_without_places'],
    ['an unknown entry', 'invited', null, 'entry'],
  ])('refuses a Session with %s', async (_case, entry, places, constraint) => {
    await expect(setEntry(entry, places)).rejects.toMatchObject({
      code: '23514',
      constraint: `agenda_session_${constraint}`,
    })
  })

  it('keeps the places people chose when a Session loses its limit or becomes open', async () => {
    await insertEventWithSession('admits-opened')
    await givePlace('org', 'admits-opened', 'admits-opened-ticket', 'admits-opened-session')
    for (const entry of ['chosen', 'open']) {
      await setEntry(entry, null, 'admits-opened-session')
      expect(await admissionOf('admits-opened')).toEqual(['place'])
    }
  })

  it.each([-1, 1001])('refuses day %i', async (day) => {
    await expect(addDay('org', 'admits', 'admits-tt', day)).rejects.toMatchObject({
      code: '23514',
      constraint: 'ticket_type_day_day',
    })
  })

  it.each([
    ['another Event', 'admits-sibling'],
    ['another Org', 'admits-foreign'],
  ])('refuses to join rows of %s', async (_case, other) => {
    const refused = (constraint: string) => ({ code: '23503', constraint })
    await expect(addDay('org', 'admits', `${other}-tt`)).rejects.toMatchObject(
      refused('ticket_type_day_org_id_event_id_ticket_type_id_fk'),
    )
    await expect(
      listSession('org', 'admits', `${other}-tt`, 'admits-session'),
    ).rejects.toMatchObject(refused('ticket_type_session_org_id_event_id_ticket_type_id_fk'))
    await expect(
      listSession('org', 'admits', 'admits-tt', `${other}-session`),
    ).rejects.toMatchObject(refused('ticket_type_session_org_id_event_id_session_id_fk'))
    await expect(
      givePlace('org', 'admits', `${other}-ticket`, 'admits-session'),
    ).rejects.toMatchObject(refused('session_place_org_id_event_id_registration_id_fk'))
    await expect(
      givePlace('org', 'admits', 'admits-ticket', `${other}-session`),
    ).rejects.toMatchObject(refused('session_place_org_id_event_id_session_id_fk'))
  })

  it('refuses rows filed under another Org than their Event’s', async () => {
    const refused = { code: '23503' }
    await expect(addDay('admits-rival', 'admits', 'admits-tt')).rejects.toMatchObject(refused)
    await expect(
      listSession('admits-rival', 'admits', 'admits-tt', 'admits-session'),
    ).rejects.toMatchObject(refused)
    await expect(
      givePlace('admits-rival', 'admits', 'admits-ticket', 'admits-session'),
    ).rejects.toMatchObject(refused)
  })

  it.each([
    ['Session', 'agenda_session', '-session', ['day']],
    ['ticket', 'registration', '-ticket', ['day', 'listed']],
    ['Ticket Type', 'ticket_type', '-tt', []],
    ['Event', 'event', '', []],
    ['Org', 'organization', '-org', []],
  ])('goes with the %s it belongs to', async (_case, table, suffix, left) => {
    const event = `admits-gone-${table}`
    const org = `${event}-org`
    await insertEventWithSession(event, org)
    await addDay(org, event, `${event}-tt`)
    await listSession(org, event, `${event}-tt`, `${event}-session`)
    await givePlace(org, event, `${event}-ticket`, `${event}-session`)
    expect(await admissionOf(event)).toEqual(['day', 'listed', 'place'])

    await pool.query(`delete from ${table} where id = $1`, [`${event}${suffix}`])

    expect(await admissionOf(event)).toEqual(left)
  })
})
