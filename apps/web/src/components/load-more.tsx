import { Button } from '#/components/ui/button'
import { CardContent } from '#/components/ui/card'
import { m } from '#/paraglide/messages'

interface LoadMoreProps {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
}

/** LoadMore below a Card's list. Without a next page it is absent, so the list ends the Card. */
export function CardLoadMore({ query }: LoadMoreProps) {
  if (!query.hasNextPage) return null
  return (
    <CardContent className="flex justify-center">
      <LoadMore query={query} />
    </CardContent>
  )
}

/** Fetches the next page of an infinite query; shown only while there is one. */
export function LoadMore({ query }: LoadMoreProps) {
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
