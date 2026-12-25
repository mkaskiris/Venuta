import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

export const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))

/** Local docker-compose Postgres (`pnpm db:up`). Override with TEST_DATABASE_URL. */
const defaultAdminUrl = 'postgres://venuta:venuta@localhost:5432/venuta'

export interface TestDatabase {
  /** Connection string of a fresh database. */
  url: string
  /** Drops the database. Close every connection first: one still open after 5 seconds fails the drop. */
  drop(): Promise<void>
}

/**
 * Creates a throwaway database on the test Postgres server and applies every
 * migration. Use it from a Vitest `globalSetup` (one database per run) and
 * `provide` the URL to tests. Never point this at Neon.
 */
export async function createTestDatabase(adminUrl?: string): Promise<TestDatabase> {
  const database = await createEmptyTestDatabase(adminUrl)
  const pool = new pg.Pool({ connectionString: database.url, max: 1 })
  try {
    await migrate(drizzle(pool), { migrationsFolder })
    return database
  } finally {
    await pool.end()
  }
}

/** For migration tests that need to seed rows in an earlier schema. */
export async function createEmptyTestDatabase(
  adminUrl = process.env.TEST_DATABASE_URL ?? defaultAdminUrl,
): Promise<TestDatabase> {
  const name = `venuta_test_${randomBytes(6).toString('hex')}`
  await withAdmin(adminUrl, (client) => client.query(`CREATE DATABASE "${name}"`))

  const url = new URL(adminUrl)
  url.pathname = `/${name}`

  return {
    url: url.toString(),
    drop: () => withAdmin(adminUrl, (client) => client.query(`DROP DATABASE IF EXISTS "${name}"`)),
  }
}

async function withAdmin(adminUrl: string, run: (client: pg.Client) => Promise<unknown>) {
  const client = new pg.Client({ connectionString: adminUrl })
  await client.connect()
  try {
    await run(client)
  } finally {
    await client.end()
  }
}
