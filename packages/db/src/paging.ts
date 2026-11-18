/** A page of rows and the cursor (the last row's id) for the next page, null on the last. */
export type Page<T> = { items: T[]; nextCursor: string | null }

/** Where a page starts: after the row `cursor` (an id), `limit` rows at most. */
export type PageRequest = { cursor?: string | undefined; limit: number }

/** The page from `limit + 1` rows read in list order: the extra row says there is a next page. */
export function toPage<T extends { id: string }>(rows: T[], limit: number): Page<T> {
  const items = rows.slice(0, limit)
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null }
}
