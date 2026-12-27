import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import {
  invalidatePublishedEvents,
  nextTicketQuery,
  personalEventsQuery,
  ticketsQuery,
} from '#/modules/event/event.queries'
import { MyTickets } from '#/modules/event/my-tickets'

/** `event` is the URL segment of the Event in front, and `orderId` the Order Stripe returns from paying. */
type MyTicketsSearch = { tab?: 'past'; event?: string; orderId?: string }

function myTicketsSearch(search: Record<string, unknown>): MyTicketsSearch {
  const { tab, event, orderId } = search
  return {
    ...(tab === 'past' ? { tab } : {}),
    // The router reads a segment that is only a code as a number when it has no letters.
    ...(typeof event === 'string' || typeof event === 'number' ? { event: String(event) } : {}),
    ...(typeof orderId === 'string' && orderId && orderId.length <= 100 ? { orderId } : {}),
  }
}

export const Route = createFileRoute('/my-tickets')({
  ssr: 'data-only',
  validateSearch: myTicketsSearch,
  // Moving between tickets changes only the address; the page fetches the one in front itself.
  shouldReload: ({ cause }) => cause === 'enter',
  loader: async ({ context: { queryClient }, location }) => {
    const { tab, event, orderId } = myTicketsSearch(location.search)
    const code = event && shortCodeOf(event)
    try {
      await Promise.all([
        queryClient.fetchInfiniteQuery({ ...personalEventsQuery('upcoming'), staleTime: 0 }),
        ...(tab === 'past'
          ? (['collection', 'otherPast'] as const).map((section) =>
              queryClient.fetchInfiniteQuery({ ...personalEventsQuery(section), staleTime: 0 }),
            )
          : []),
        // The linked Event may be on neither list's first page. The page handles its failure.
        code ? queryClient.prefetchQuery({ ...ticketsQuery(code, orderId), staleTime: 0 }) : null,
      ])
    } catch (error) {
      // A Buyer who registered as a guest has no password.
      if (isCode(error, 'UNAUTHORIZED')) throw toSignIn(location, 'code')
      throw error
    }
    // A ticket claimed here changes both home and the public Event page.
    void queryClient.invalidateQueries({
      queryKey: nextTicketQuery().queryKey,
      refetchType: 'none',
    })
    invalidatePublishedEvents(queryClient)
  },
  component: MyTicketsPage,
})

function MyTicketsPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <MyTickets
      {...search}
      onChoose={(event) => void navigate({ search: { event }, replace: true, resetScroll: false })}
      onClose={() => void navigate({ search: { tab: 'past' }, replace: true, resetScroll: false })}
    />
  )
}
