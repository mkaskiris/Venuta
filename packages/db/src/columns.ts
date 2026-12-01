import { type Column, type SQL, sql, type Table } from 'drizzle-orm'
import { timestamp } from 'drizzle-orm/pg-core'

/** `created_at` / `updated_at` in UTC (timestamptz). */
export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}

/**
 * `column` of `table`, qualified by hand: in a one-table statement Drizzle
 * leaves columns bare, which inside a subquery on another table would name
 * that table's column instead.
 */
export function qualified(table: Table, column: Column): SQL {
  return sql`${table}.${sql.identifier(column.name)}`
}
