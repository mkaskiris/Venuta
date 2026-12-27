import type { InfiniteData } from '@tanstack/react-query'

/** Cursor paging shared by the Org's lists: each page names where the next starts. */
export const paging = {
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (page: { nextCursor: string | null }) => page.nextCursor ?? undefined,
}

/** A cached paged list with `update` made to the items of each page. */
export function updateItems<Page extends { items: unknown[] }, Cursor>(
  cached: InfiniteData<Page, Cursor> | undefined,
  update: (items: Page['items']) => Page['items'],
): InfiniteData<Page, Cursor> | undefined {
  return (
    cached && {
      ...cached,
      pages: cached.pages.map((page) => ({ ...page, items: update(page.items) })),
    }
  )
}
