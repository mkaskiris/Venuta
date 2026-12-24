import type { QueryClient, QueryKey } from '@tanstack/react-query'

/**
 * Restarts a fetch in flight for data a write was just cached in: it may have been read before
 * the write. Restarted, not cancelled, so what else it would have brought still arrives.
 */
export function restartFetch(queryClient: QueryClient, queryKey: QueryKey) {
  void queryClient.invalidateQueries({ queryKey, fetchStatus: 'fetching' })
}
