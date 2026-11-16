import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import * as schema from './schema/index.ts'

/**
 * Creates a Drizzle client backed by a `pg` pool (standard driver).
 * For long-lived Node processes: scripts, tests, migrations.
 * Do not use `@neondatabase/serverless` — it doesn't work against local Postgres.
 */
export function createDb(connectionString: string) {
  return drizzle(connectionString, { schema })
}

export type Db = ReturnType<typeof createDb>

/**
 * Opens a Drizzle client on a single connection for one request. Call
 * `close()` once the request is done. On Workers a connection can't outlive
 * its request; Hyperdrive does the pooling.
 */
export function openRequestDb(connectionString: string): { db: Db; close: () => Promise<void> } {
  const pool = new pg.Pool({ connectionString, max: 1 })
  return { db: drizzle(pool, { schema }), close: () => pool.end() }
}

export { schema }
export { type BusinessErrorCode, fail, ok, type Result } from './result.ts'
