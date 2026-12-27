import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { notFoundIfMissing } from '#/lib/orpc-errors'
import { publishedSpeakerQuery } from '#/modules/event/event.queries'
import { promoCodeSearch } from '#/modules/event/promo-code-link'
import { PublicSpeaker } from '#/modules/event/public-speaker'

/** A Speaker's public page. An outdated slug moves permanently to the current one, as the Event's does, and `?code=` stays for the way back to it. */
export const Route = createFileRoute('/events/$slug_/speakers/$speakerId')({
  ssr: true,
  validateSearch: promoCodeSearch,
  loaderDeps: ({ search }) => ({ promoCode: search.code }),
  loader: async ({ context, params: { slug, speakerId }, deps: { promoCode } }) => {
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const { event, speaker } = await context.queryClient
      .fetchQuery(publishedSpeakerQuery(code, speakerId))
      .catch(notFoundIfMissing)
    if (event.slug !== slug) {
      throw redirect({
        to: '/events/$slug/speakers/$speakerId',
        params: { slug: event.slug, speakerId },
        search: { code: promoCode },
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
  const { code: promoCode } = Route.useSearch()
  const { data } = useSuspenseQuery(publishedSpeakerQuery(shortCodeOf(slug) ?? '', speakerId))
  return <PublicSpeaker page={data} promoCode={promoCode} />
}
