import { useSuspenseQuery } from '@tanstack/react-query'
import { ClientOnly, createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { isCode } from '#/lib/orpc-errors'
import { publishedEventQuery } from '#/modules/event/event.queries'
import { formatInZone, toWallClock } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

/**
 * A Published Event's public page, for anyone. Only the short code after the
 * last hyphen finds it; any other title part moves permanently to the current slug.
 */
export const Route = createFileRoute('/events/$slug')({
  ssr: true,
  loader: async ({ context, params: { slug } }) => {
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const page = await context.queryClient.fetchQuery(publishedEventQuery(code)).catch((error) => {
      if (isCode(error, 'NOT_FOUND')) throw notFound()
      throw error
    })
    if (page.event.slug !== slug) {
      throw redirect({ to: '/events/$slug', params: { slug: page.event.slug }, statusCode: 301 })
    }
    return { title: page.event.title }
  },
  head: ({ loaderData }) => ({ meta: loaderData ? [{ title: loaderData.title }] : [] }),
  component: PublicEvent,
})

function PublicEvent() {
  const { slug } = Route.useParams()
  const { data } = useSuspenseQuery({
    ...publishedEventQuery(shortCodeOf(slug) ?? ''),
    // The loader just fetched it.
    refetchOnMount: false,
  })
  const { event, member } = data
  const { location, timeZone } = event
  const ended = new Date(event.endsAt).getTime() <= Date.now()

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-bold">{event.title}</h1>
        <p className="text-muted-foreground">
          {m.events_public_hosted_by({ org: event.org.name })}
        </p>
        {ended ? <p className="font-medium">{m.events_public_ended()}</p> : null}
      </header>
      {event.description ? <p className="whitespace-pre-line">{event.description}</p> : null}
      <dl className="grid grid-cols-[8rem_1fr] gap-2 text-sm [&_dd]:whitespace-pre-line [&_dt]:text-muted-foreground">
        <dt>{m.events_field_starts_at()}</dt>
        <dd>
          {formatInZone(event.startsAt, timeZone)}
          <ViewerTime instant={event.startsAt} timeZone={timeZone} />
        </dd>
        <dt>{m.events_field_ends_at()}</dt>
        <dd>
          {formatInZone(event.endsAt, timeZone)}
          <ViewerTime instant={event.endsAt} timeZone={timeZone} />
        </dd>
        {location.kind === 'in_person' ? (
          <>
            <dt>{m.events_field_venue_name()}</dt>
            <dd>{location.venueName}</dd>
            <dt>{m.events_field_address()}</dt>
            <dd>{location.address}</dd>
          </>
        ) : (
          <>
            <dt>{m.events_field_location()}</dt>
            <dd>{m.events_location_online()}</dd>
            {member?.joinLink ? (
              <>
                <dt>{m.events_field_url()}</dt>
                <dd>{member.joinLink}</dd>
              </>
            ) : null}
          </>
        )}
      </dl>
      {member ? (
        <Link
          to="/orgs/$orgSlug/events/$slug"
          params={{ orgSlug: event.org.slug, slug: event.slug }}
          className="block text-sm underline"
        >
          {m.events_public_manage()}
        </Link>
      ) : null}
    </main>
  )
}

/**
 * `instant` in the viewer's own time zone, when its wall-clock time there
 * differs from the Event's. Only the browser knows that zone, so it renders
 * after hydration.
 */
function ViewerTime({ instant, timeZone }: { instant: Date; timeZone: string }) {
  return (
    <ClientOnly>
      <ViewerTimeText instant={instant} timeZone={timeZone} />
    </ClientOnly>
  )
}

function ViewerTimeText({ instant, timeZone }: { instant: Date; timeZone: string }) {
  const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (toWallClock(new Date(instant), viewerZone) === toWallClock(new Date(instant), timeZone)) {
    return null
  }
  return (
    <span className="block text-muted-foreground">
      {m.events_public_your_time({ time: formatInZone(instant, viewerZone) })}
    </span>
  )
}
