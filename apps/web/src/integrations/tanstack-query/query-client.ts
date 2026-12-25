import { environmentManager, QueryClient } from '@tanstack/react-query'
import { isRefusal } from '#/lib/orpc-errors'

export function getContext() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Fresh for 30s, so a hover preload or a window refocus right after a fetch
        // doesn't refetch. A mutation writes or invalidates every query it changes.
        staleTime: 30_000,
        // As TanStack Query's own default (3, or none on the server), except for a refusal.
        retry: environmentManager.isServer()
          ? false
          : (failures, error) => failures < 3 && !isRefusal(error),
      },
    },
  })

  // A `retry` default also reaches loaders, whose error page would then wait 7s. Every fetch,
  // prefetch and ensure method goes through this one; `query` and `infiniteQuery` don't.
  const fetchQuery: QueryClient['fetchQuery'] = queryClient.fetchQuery.bind(queryClient)
  queryClient.fetchQuery = (options) => fetchQuery({ retry: false, ...options })

  return {
    queryClient,
  }
}
