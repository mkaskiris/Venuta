import { QueryClient } from '@tanstack/react-query'

export function getContext() {
  // Fresh for 30s, so a hover preload or a window refocus right after a fetch
  // doesn't refetch. A mutation writes or invalidates every query it changes.
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })

  return {
    queryClient,
  }
}
export default function TanstackQueryProvider() {}
