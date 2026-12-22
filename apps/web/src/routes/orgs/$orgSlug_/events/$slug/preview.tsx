import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { ArrowLeft } from 'lucide-react'
import { notFoundIfMissing } from '#/lib/orpc-errors'
import { draftPreviewQuery, eventQuery } from '#/modules/event/event.queries'
import { EventNotFound } from '#/modules/event/event-not-found'
import { PublicEvent } from '#/modules/event/public-event'
import { m } from '#/paraglide/messages'

/**
 * A Draft's public page as visitors will see it, for the Org's Members. The workspace's route
 * lets it fill the page, but stays mounted, so unsaved Details are still there on the way back.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/preview')({
  ssr: 'data-only',
  loader: async ({ context: { queryClient }, params: { orgSlug, slug }, parentMatchPromise }) => {
    const code = shortCodeOf(slug)
    if (!code) return
    // The workspace's loader has then cached the Event, or is redirecting or refusing the caller.
    await parentMatchPromise
    if (queryClient.getQueryData(eventQuery(orgSlug, code).queryKey)?.slug !== slug) return
    const { event } = await queryClient
      .fetchQuery(draftPreviewQuery(orgSlug, code))
      .catch(notFoundIfMissing)
    return { title: event.title }
  },
  head: ({ loaderData }) => ({
    meta: [
      { name: 'robots', content: 'noindex' },
      ...(loaderData ? [{ title: `${loaderData.title} · Venuta` }] : []),
    ],
  }),
  component: DraftPreview,
  notFoundComponent: () => <EventNotFound orgSlug={Route.useParams().orgSlug} />,
})

function DraftPreview() {
  const { orgSlug, slug } = Route.useParams()
  const { data } = useSuspenseQuery(draftPreviewQuery(orgSlug, shortCodeOf(slug) ?? ''))

  return (
    <>
      <aside aria-label={m.events_preview_title()} className="border-b-2 border-foreground bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 text-sm sm:px-8">
          <p>
            <span className="font-semibold">{m.events_preview_title()}</span>{' '}
            {m.events_preview_description()}
          </p>
          <Link
            to="/orgs/$orgSlug/events/$slug"
            params={{ orgSlug, slug: data.event.slug }}
            className="inline-flex min-h-11 items-center gap-1.5"
          >
            <ArrowLeft aria-hidden className="size-4" />
            {m.events_preview_back()}
          </Link>
        </div>
      </aside>
      <PublicEvent page={{ event: data.event, viewer: null }} preview />
    </>
  )
}
