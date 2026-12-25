import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import type { ReactNode, Ref } from 'react'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '#/components/ui/card'
import { Headline } from '#/components/ui/headline'
import { useKeepFocus } from '#/components/use-keep-focus'
import { nextTicketQuery } from '#/modules/event/event.queries'
import { Ticket } from '#/modules/event/ticket'
import { countdown, formatInZone } from '#/modules/event/wall-clock'
import {
  myInvitationsQuery,
  roleLabel,
  useAnswerInvitation,
} from '#/modules/organization/invitation.queries'
import { OrgLinks } from '#/modules/organization/org-switcher'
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
    <main className="mx-auto max-w-2xl px-4 py-8 wrap-anywhere sm:py-14">
      <Session me={me} />
    </main>
  )
}

function Session({ me }: { me: ReturnType<typeof useQuery<Me>> }) {
  if (me.isPending) return null
  // A failed refetch keeps the old data, so check isSuccess.
  if (me.isSuccess) return <SignedIn person={me.data} />
  return (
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
  )
}

function SignedIn({ person }: { person: Me }) {
  const { title, keepFocus } = useKeepFocus<HTMLHeadingElement>()
  return (
    <div className="grid gap-6">
      <header className="flex flex-col items-start justify-between gap-x-6 gap-y-4 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <Headline size="compact" ref={title} tabIndex={-1} className="outline-none">
            Venuta
          </Headline>
          <p className="text-muted-foreground">
            {m.auth_signed_in_as({ name: person.name, email: person.email })}
          </p>
        </div>
        <div className="shrink-0">
          <Button asChild size="lg">
            <Link to="/new">{m.org_new_link()}</Link>
          </Button>
        </div>
      </header>
      <MyInvitations cardRef={keepFocus} />
      <NextTicket />
      <MyOrgs />
    </div>
  )
}

/** One titled card on the home page. */
function HomeCard({
  title,
  titleRef,
  cardRef,
  children,
}: {
  title: ReactNode
  /** For a title that takes the focus. */
  titleRef?: Ref<HTMLDivElement>
  cardRef?: Ref<HTMLDivElement>
  children?: ReactNode
}) {
  return (
    <Card ref={cardRef}>
      <CardHeader>
        <CardTitle
          as="h2"
          ref={titleRef}
          tabIndex={titleRef ? -1 : undefined}
          className="outline-none"
        >
          {title}
        </CardTitle>
      </CardHeader>
      {children ? <CardContent className="grid gap-4">{children}</CardContent> : null}
    </Card>
  )
}

/** The ticket the signed-in Person needs next. */
function NextTicket() {
  const { data: next } = useQuery(nextTicketQuery())
  return (
    <HomeCard
      title={
        <Link className="inline-flex items-center gap-2" to="/my-tickets" preload={false}>
          {m.my_tickets_title()} <ArrowRight className="size-4" aria-hidden />
        </Link>
      }
    >
      {next ? (
        <div className="relative flex items-center gap-5">
          <div aria-hidden className="w-28 shrink-0 sm:w-36">
            <Ticket
              look={next.look}
              orgName={next.orgName}
              ticketType={next.ticketType}
              startsAt={next.startsAt}
              timeZone={next.timeZone}
              bannerUrl={next.bannerUrl}
            />
          </div>
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-semibold text-accent-foreground">
              {countdown(next.startsAt, next.timeZone)}
            </p>
            <p className="text-lg font-semibold">
              {/* The link covers the ticket too. */}
              <Link
                className="after:absolute after:inset-0"
                to="/my-tickets"
                search={{ event: next.slug }}
                preload={false}
              >
                {next.title}
              </Link>
            </p>
            <p className="text-muted-foreground">{formatInZone(next.startsAt, next.timeZone)}</p>
            <p className="whitespace-pre-line text-muted-foreground">
              {next.venueName ?? m.events_location_online()}
            </p>
            {next.status === 'others' ? <p>{m.my_tickets_others()}</p> : null}
          </div>
        </div>
      ) : null}
    </HomeCard>
  )
}

function MyOrgs() {
  const orgs = useQuery(orpc.org.list.queryOptions())
  if (!orgs.isSuccess || !orgs.data.length) return null
  return (
    <HomeCard title={m.org_switcher_label()}>
      <OrgLinks orgs={orgs.data} />
    </HomeCard>
  )
}

/**
 * The signed-in Person's open invitations. A Person who signs up after being
 * invited finds theirs here.
 */
function MyInvitations({ cardRef }: { cardRef: Ref<HTMLDivElement> }) {
  const { title, keepFocus } = useKeepFocus()
  const invitations = useInfiniteQuery(myInvitationsQuery())
  const accept = useAnswerInvitation()
  const items = invitations.data?.pages.flatMap((page) => page.items)
  if (!items?.length) return null

  return (
    <HomeCard title={m.home_invitations_title()} titleRef={title} cardRef={cardRef}>
      {accept.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.invitation_invalid_description()}</AlertDescription>
        </Alert>
      ) : null}
      <ul className="divide-y">
        {items.map((invitation) => (
          <li
            key={invitation.id}
            ref={keepFocus}
            className="grid grid-cols-[1fr_auto] items-center gap-4 py-3 first:pt-0 last:pb-0"
          >
            {m.home_invitation_item({
              org: invitation.orgName,
              role: roleLabel(invitation.role),
            })}
            <Button
              variant="outline"
              pending={accept.isPending}
              onClick={() => accept.mutate({ invitationId: invitation.id, answer: 'accept' })}
            >
              {m.invitation_accept()}
            </Button>
          </li>
        ))}
      </ul>
      <LoadMore query={invitations} />
    </HomeCard>
  )
}
