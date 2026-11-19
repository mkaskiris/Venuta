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
      insert into organization (id, name, slug) values ('org-a', 'A', 'a'), ('org-b', 'B', 'b');
      insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code)
        values ('event-a', 'org-a', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
          'Europe/Athens', 'https://example.com/join', 'abcd2345');
    `)

    await expect(
      pool.query(
        `insert into ticket_type (id, org_id, event_id, name) values ('tt', 'org-b', 'event-a', 'General')`,
      ),
    ).rejects.toMatchObject({ code: '23503' })
  })

  it('refuses a Registration whose Ticket Type belongs to another Event', async () => {
    await pool.query(`
      insert into organization (id, name, slug) values ('org-c', 'C', 'c');
      insert into person (id, name, email) values ('person-c', 'Ada', 'ada@example.com');
      insert into event (id, org_id, title, starts_at, ends_at, time_zone, online_url, short_code)
        values
          ('event-c1', 'org-c', 'Summit', '2026-07-01T10:00Z', '2026-07-01T18:00Z',
            'Europe/Athens', 'https://example.com/join', 'cdef2345'),
          ('event-c2', 'org-c', 'Meetup', '2026-08-01T10:00Z', '2026-08-01T18:00Z',
            'Europe/Athens', 'https://example.com/join', 'cdef6789');
      insert into ticket_type (id, org_id, event_id, name) values ('tt-c2', 'org-c', 'event-c2', 'General');
    `)

    await expect(
      pool.query(
        `insert into registration (id, org_id, event_id, ticket_type_id, person_id)
          values ('reg', 'org-c', 'event-c1', 'tt-c2', 'person-c')`,
      ),
    ).rejects.toMatchObject({ code: '23503' })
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
