import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { notFoundIfMissing } from '#/lib/orpc-errors'
import { publishedSpeakerQuery } from '#/modules/event/event.queries'
import { PublicSpeaker } from '#/modules/event/public-speaker'

/**
 * A Speaker's public page under a Published or Cancelled Event, for anyone. As on the Event's
 * page, an outdated title part of its slug moves permanently to the current one.
 */
export const Route = createFileRoute('/events/$slug_/speakers/$speakerId')({
  ssr: true,
  loader: async ({ context, params: { slug, speakerId } }) => {
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const { event, speaker } = await context.queryClient
      .fetchQuery(publishedSpeakerQuery(code, speakerId))
      .catch(notFoundIfMissing)
    if (event.slug !== slug) {
      throw redirect({
        to: '/events/$slug/speakers/$speakerId',
        params: { slug: event.slug, speakerId },
        statusCode: 301,
      })
    }
    return { title: `${speaker.name} · ${event.title}` }
  },
  head: ({ loaderData }) => ({
    meta: loaderData ? [{ title: `${loaderData.title} · Venuta` }] : [],
  }),
  component: PublicSpeakerPage,
})

function PublicSpeakerPage() {
  const { slug, speakerId } = Route.useParams()
  const { data } = useSuspenseQuery(publishedSpeakerQuery(shortCodeOf(slug) ?? '', speakerId))
  return <PublicSpeaker page={data} />
}
