import { asc, type Column, desc, type SQL, sql } from 'drizzle-orm'

/** The last row's own values, checked by `core`, not a row to look up: it may be gone by the next page. */
export type Cursor = [sortValue: string, id: string]

/** A page of rows and the cursor for the next page, as opaque text; null on the last. */
export type Page<T> = { items: T[]; nextCursor: string | null }

export type PageRequest = { cursor?: Cursor | undefined; limit: number }

/** Orders a list by `column`, then `id`. A cursor only sets where to start: the query still needs its own scope. */
export function pageOrder(column: Column, id: Column, direction: 'asc' | 'desc') {
  const [sort, beyond] = direction === 'asc' ? [asc, sql.raw('>')] : [desc, sql.raw('<')]
  return {
    sortValue:
      column.dataType === 'date'
        ? // As text: a JavaScript date drops the microseconds, and with them rows between two pages.
          sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
        : sql<string>`${column}`,
    after: (cursor: Cursor | undefined): SQL | undefined =>
      cursor && sql`(${column}, ${id}) ${beyond} (${cursor[0]}, ${cursor[1]})`,
    orderBy: [sort(column), sort(id)],
  }
}

/** The page from `limit + 1` rows read in list order: the extra row says there is a next page. */
export function toPage<T extends { id: string; sortValue: string }>(
  rows: T[],
  limit: number,
): Page<Omit<T, 'sortValue'>> {
  const shown = rows.slice(0, limit)
  const last = rows.length > limit ? shown.at(-1) : undefined
  return {
    items: shown.map(({ sortValue: _, ...item }) => item),
    nextCursor: last ? JSON.stringify([last.sortValue, last.id] satisfies Cursor) : null,
  }
}
