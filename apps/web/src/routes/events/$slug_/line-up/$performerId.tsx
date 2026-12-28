import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { notFoundIfMissing } from '#/lib/orpc-errors'
import { publishedPerformerQuery } from '#/modules/event/event.queries'
import { linkPreviewHead } from '#/modules/event/link-preview-tags'
import { promoCodeSearch } from '#/modules/event/promo-code-link'
import { PublicPerformer } from '#/modules/event/public-performer'

/** A Performer's public page. An outdated slug moves permanently to the current one, as the Event's does, and `?code=` stays for the way back to it. */
export const Route = createFileRoute('/events/$slug_/line-up/$performerId')({
  ssr: true,
  validateSearch: promoCodeSearch,
  loaderDeps: ({ search }) => ({ promoCode: search.code }),
  loader: async ({ context, params: { slug, performerId }, deps: { promoCode } }) => {
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const { event, performer, linkPreview } = await context.queryClient
      .fetchQuery(publishedPerformerQuery(code, performerId))
      .catch(notFoundIfMissing)
    if (event.slug !== slug) {
      throw redirect({
        to: '/events/$slug/line-up/$performerId',
        params: { slug: event.slug, performerId },
        search: { code: promoCode },
        statusCode: 301,
      })
    }
    return { title: `${performer.name} · ${event.title}`, preview: linkPreview }
  },
  head: ({ loaderData }) => (loaderData ? linkPreviewHead(loaderData) : {}),
  component: PublicPerformerPage,
})

function PublicPerformerPage() {
  const { slug, performerId } = Route.useParams()
  const { code: promoCode } = Route.useSearch()
  const { data } = useSuspenseQuery(publishedPerformerQuery(shortCodeOf(slug) ?? '', performerId))
  return <PublicPerformer page={data} promoCode={promoCode} />
}
