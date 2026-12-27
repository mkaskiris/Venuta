import { type Column, type SQL, sql, type Table } from 'drizzle-orm'
import { integer, timestamp } from 'drizzle-orm/pg-core'

/** `created_at` / `updated_at` in UTC (timestamptz). */
export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}

/** The `version` of `table`, raised by every update of a row, so a write from an outdated copy is refused (docs/adr/0005). */
export const bumpedVersion = (table: string) =>
  integer('version')
    .notNull()
    .default(0)
    // Without it Drizzle runs $onUpdate on insert too, which fails there.
    .$defaultFn(() => 0)
    // Qualified: an UPDATE ... FROM another table with one would make a bare `version` ambiguous.
    .$onUpdate(() => sql`${sql.identifier(table)}."version" + 1`)

/**
 * `column` of `table`, qualified by hand: in a one-table statement Drizzle
 * leaves columns bare, which inside a subquery on another table would name
 * that table's column instead.
 */
export function qualified(table: Table, column: Column): SQL {
  return sql`${table}.${sql.identifier(column.name)}`
}
