import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from './schema/index.ts'

/**
 * Creates a Drizzle client using the standard `pg` driver.
 * - Local: docker-compose Postgres connection string.
 * - Workers: the Hyperdrive binding's `connectionString`.
 * Do not use `@neondatabase/serverless` — it doesn't work against local Postgres.
 */
export function createDb(connectionString: string) {
  return drizzle(connectionString, { schema })
}

export type Db = ReturnType<typeof createDb>

export { schema }
