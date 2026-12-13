import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { StubPanel } from '#/components/ui/card'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { myEventsQuery } from '#/modules/event/event.queries'
import { formatInZone } from '#/modules/event/wall-clock'
import {
  myInvitationsQuery,
  roleLabel,
  useAnswerInvitation,
} from '#/modules/organization/invitation.queries'
import { OrgSwitcher } from '#/modules/organization/org-switcher'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

const meQuery = orpc.me.queryOptions({ retry: false })

export const Route = createFileRoute('/')({
  ssr: true,
  loader: async ({ context: { queryClient } }) => {
    // A signed-out visitor fails `me`, and has no invitations to fetch.
    await queryClient.prefetchQuery(meQuery)
    if (queryClient.getQueryData(meQuery.queryKey)) {
      await queryClient.prefetchInfiniteQuery(myInvitationsQuery())
    }
  },
  component: Home,
})

/** The signed-in Person, with their Profile's name and photo. */
type Me = Awaited<ReturnType<typeof client.me>>

function Home() {
  const me = useQuery(meQuery)

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:py-14">
      <StubPanel barcode>
        <div className="flex items-center gap-3 py-5 sm:gap-5 sm:py-10">
          <img src="/venuta.svg" alt="" className="size-14 sm:size-24" />
          <PosterHeadline>Venuta</PosterHeadline>
        </div>
      </StubPanel>
      <Session me={me} />
    </main>
  )
}

function Session({ me }: { me: ReturnType<typeof useQuery<Me>> }) {
  if (me.isPending) return null
  // A failed refetch keeps the old data, so check isSuccess.
  if (me.isSuccess) return <SignedIn person={me.data} />
  return (
    <div className="flex flex-col gap-5 border-b-2 border-foreground pb-6 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xl font-medium">{m.auth_sign_up_description()}</p>
      <Button asChild size="lg">
        <Link to="/sign-up">
          {m.auth_sign_up()}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </div>
  )
}

function SignedIn({ person }: { person: Me }) {
  return (
    <div className="space-y-6">
      <p className="wrap-anywhere border-b-2 border-foreground pb-5 text-muted-foreground">
        {m.auth_signed_in_as({ name: person.name, email: person.email })}
      </p>
      <MyInvitations />
      <MyEvents />
      <OrgSwitcher />
      <Button asChild>
        <Link to="/new">{m.org_new_link()}</Link>
      </Button>
    </div>
  )
}

/** The Events the signed-in Person is registered for that haven't ended, soonest first. */
function MyEvents() {
  const events = useQuery(myEventsQuery())
  if (!events.data?.length) return null

  return (
    <section className="space-y-3 border-b pb-5">
      <h2 className="text-sm font-medium text-muted-foreground">{m.home_your_events_title()}</h2>
      <ul className="space-y-2">
        {events.data.map((event) => (
          <li
            key={event.shortCode}
            className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
          >
            <Link
              to="/events/$slug"
              params={{ slug: event.slug }}
              className="wrap-anywhere font-semibold"
            >
              {event.title}
            </Link>
            <span className="shrink-0 text-sm text-muted-foreground">
              {formatInZone(event.startsAt, event.timeZone)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * The signed-in Person's open invitations. A Person who signs up after being
 * invited finds theirs here.
 */
function MyInvitations() {
  const invitations = useInfiniteQuery(myInvitationsQuery())
  const accept = useAnswerInvitation()
  const items = invitations.data?.pages.flatMap((page) => page.items)
  if (!items?.length) return null

  return (
    <section className="space-y-3 border-b pb-5">
      <h2 className="text-sm font-medium text-muted-foreground">{m.home_invitations_title()}</h2>
      {accept.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.invitation_invalid_description()}</AlertDescription>
        </Alert>
      ) : null}
      <ul className="space-y-2">
        {items.map((invitation) => (
          <li key={invitation.id} className="grid grid-cols-[1fr_auto] items-center gap-4">
            <span className="wrap-anywhere">
              {m.home_invitation_item({
                org: invitation.orgName,
                role: roleLabel(invitation.role),
              })}
            </span>
            <Button
              disabled={accept.isPending}
              onClick={() => accept.mutate({ invitationId: invitation.id, answer: 'accept' })}
            >
              {m.invitation_accept()}
            </Button>
          </li>
        ))}
      </ul>
      <LoadMore query={invitations} />
    </section>
  )
}
