import { Button } from '#/components/ui/button'
import { m } from '#/paraglide/messages'

/** Fetches the next page of an infinite query; shown only while there is one. */
export function LoadMore({
  query,
}: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
}) {
  if (!query.hasNextPage) return null
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={query.isFetchingNextPage}
      onClick={() => query.fetchNextPage()}
    >
      {query.isFetchingNextPage ? m.load_more_loading() : m.load_more()}
    </Button>
  )
}
