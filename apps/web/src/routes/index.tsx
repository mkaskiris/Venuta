import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { SideColumn } from '#/components/page-section'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent } from '#/components/ui/card'
import { Headline } from '#/components/ui/headline'
import {
  eventsYouRunQuery,
  nextTicketQuery,
  personalEventsQuery,
} from '#/modules/event/event.queries'
import { EventsYouRun } from '#/modules/event/events-you-run'
import { FrontTicket, MoreTickets } from '#/modules/event/home-tickets'
import { isLive } from '#/modules/event/personal-events'
import { useTicketStack } from '#/modules/event/ticket-stack'
import { myInvitationsQuery } from '#/modules/organization/invitation.queries'
import { MyInvitations } from '#/modules/organization/my-invitations'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

const meQuery = orpc.me.queryOptions({ retry: false })

export const Route = createFileRoute('/')({
  ssr: true,
  // Its list of tickets claims the ones waiting for the Person, which a hover must not do.
  preload: false,
  loader: async ({ context: { queryClient } }) => {
    // A signed-out visitor fails `me`, and has nothing else to fetch.
    await queryClient.prefetchQuery(meQuery)
    if (!queryClient.getQueryData(meQuery.queryKey)) return
    await Promise.all([
      queryClient.prefetchInfiniteQuery(myInvitationsQuery()),
      queryClient.prefetchQuery(orpc.org.list.queryOptions()),
      queryClient.prefetchQuery(eventsYouRunQuery()),
      queryClient.prefetchInfiniteQuery(personalEventsQuery('upcoming')),
      queryClient.prefetchQuery(nextTicketQuery()),
    ])
  },
  component: Home,
})

function Home() {
  const me = useQuery(meQuery)
  // Not `isPending` or `isError`: a prefetch that failed on the server reports as pending, and a
  // failed refetch keeps its old data.
  return me.isSuccess ? <SignedIn /> : <SignedOut />
}

function SignedOut() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 wrap-anywhere sm:py-14">
      <Card>
        <CardContent className="grid justify-items-center gap-6 py-6 text-center sm:py-12">
          <img src="/venuta.svg" alt="" className="size-16 sm:size-20" />
          <div className="space-y-3">
            <Headline>Venuta</Headline>
            <p className="text-lg text-muted-foreground">{m.auth_sign_up_description()}</p>
          </div>
          <Button asChild size="lg">
            <Link to="/sign-up">
              {m.auth_sign_up()}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  )
}

function SignedIn() {
  const next = useQuery(nextTicketQuery())
  const upcoming = useInfiniteQuery(personalEventsQuery('upcoming'))
  const orgs = useQuery(orpc.org.list.queryOptions())
  const events = useQuery(eventsYouRunQuery())

  const live = upcoming.data?.pages.flatMap((page) => page.items).filter(isLive) ?? []
  // The list has a ticket it just claimed, which `next` may have missed. `next` is for one that
  // only a later page of the list has.
  const first = live.find(({ status }) => status !== 'pending') ?? next.data
  const stack = useTicketStack(
    (first ? [first, ...live.filter(({ shortCode }) => shortCode !== first.shortCode)] : []).map(
      (item) => ({ ...item, id: item.shortCode }),
    ),
  )
  const front = stack.chosen
  const more = live.filter(({ shortCode }) => shortCode !== front?.shortCode)
  const loaded = next.isSuccess && upcoming.isSuccess && orgs.isSuccess
  const runsEvents = !!orgs.data?.length

  const eventsYouRun = orgs.data?.length ? (
    <EventsYouRun as={front ? 'h2' : 'h1'} orgs={orgs.data} events={events.data} />
  ) : null
  const moreTickets = more.length ? (
    <MoreTickets
      as={front || runsEvents ? 'h2' : 'h1'}
      title={front ? m.home_more_tickets() : m.my_tickets_title()}
      items={more}
    />
  ) : null
  return (
    // Clipped, because a ticket leaving the stack can reach past a phone's edge.
    <main className="overflow-x-clip">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] gap-8 px-5 pt-4 pb-14 wrap-anywhere sm:px-8">
        <MyInvitations />
        {next.isError || upcoming.isError || orgs.isError || events.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
          </Alert>
        ) : null}
        <FrontTicket stack={stack} />
        {eventsYouRun && moreTickets ? (
          <SideColumn side={moreTickets}>{eventsYouRun}</SideColumn>
        ) : (
          (eventsYouRun ?? moreTickets)
        )}
        {loaded && !front && !more.length && !runsEvents ? (
          <Welcome />
        ) : (
          <Link to="/new" className="justify-self-start text-sm text-muted-foreground">
            {m.org_new_link()}
          </Link>
        )}
      </div>
    </main>
  )
}

/** For a Person with no ticket coming up and no Org. */
function Welcome() {
  return (
    <Card>
      <CardContent className="grid justify-items-center gap-6 py-6 text-center sm:py-12">
        <div className="space-y-3">
          <Headline size="compact">{m.home_welcome_title()}</Headline>
          <p className="text-muted-foreground">{m.home_welcome_description()}</p>
        </div>
        <Button asChild variant="outline" size="lg">
          <Link to="/new">{m.org_new_link()}</Link>
        </Button>
      </CardContent>
    </Card>
  )
}
