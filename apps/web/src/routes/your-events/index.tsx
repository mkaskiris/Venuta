import { useSuspenseInfiniteQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import {
  invalidatePublishedEvents,
  myEventsQuery,
  personalEventsQuery,
} from '#/modules/event/event.queries'
import { PersonalEvents } from '#/modules/event/personal-events'
import { m } from '#/paraglide/messages'

export const Route = createFileRoute('/your-events/')({
  ssr: 'data-only',
  loader: async ({ context: { queryClient }, location }) => {
    try {
      await Promise.all([
        queryClient.fetchInfiniteQuery(personalEventsQuery('upcoming')),
        queryClient.fetchInfiniteQuery(personalEventsQuery('past')),
      ])
    } catch (error) {
      if (isCode(error, 'UNAUTHORIZED')) throw toSignIn(location)
      throw error
    }
    // A ticket claimed here changes both home and the public Event page.
    void queryClient.invalidateQueries({ queryKey: myEventsQuery().queryKey, refetchType: 'none' })
    invalidatePublishedEvents(queryClient)
  },
  component: YourEvents,
})

function YourEvents() {
  return (
    <main className="mx-auto max-w-2xl space-y-8 px-4 py-8">
      <PosterHeadline size="compact">{m.home_your_events_title()}</PosterHeadline>
      <Section section="upcoming" />
      <Section section="past" />
    </main>
  )
}

function Section({ section }: { section: 'upcoming' | 'past' }) {
  const query = useSuspenseInfiniteQuery(personalEventsQuery(section))
  const items = query.data.pages.flatMap((page) => page.items)
  const past = section === 'past'
  return (
    <section aria-labelledby={section} className="space-y-3">
      <h2 id={section} className="border-b-2 pb-2 text-2xl">
        {past ? m.your_events_past() : m.your_events_upcoming()}
      </h2>
      {items.length ? (
        <PersonalEvents items={items} />
      ) : (
        <p className="text-muted-foreground">
          {past ? m.your_events_no_past() : m.your_events_no_upcoming()}
        </p>
      )}
      {query.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      <LoadMore query={query} />
    </section>
  )
}
