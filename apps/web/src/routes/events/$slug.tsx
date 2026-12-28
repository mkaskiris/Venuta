import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { notFoundIfMissing } from '#/lib/orpc-errors'
import { publishedEventQuery } from '#/modules/event/event.queries'
import { linkPreviewHead } from '#/modules/event/link-preview-tags'
import { promoCodeSearch } from '#/modules/event/promo-code-link'
import { PublicEvent } from '#/modules/event/public-event'

/**
 * A Published or Cancelled Event's public page, for anyone. Only the short code after the
 * last hyphen finds it; any other title part moves permanently to the current slug. `?code=` is
 * the promo code its prices are after.
 */
export const Route = createFileRoute('/events/$slug')({
  ssr: true,
  // Loading it claims the tickets waiting for the Person, which a hover must not do.
  preload: false,
  validateSearch: promoCodeSearch,
  loaderDeps: ({ search }) => ({ promoCode: search.code }),
  loader: async ({ context, params: { slug }, deps: { promoCode } }) => {
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const page = await context.queryClient
      .fetchQuery(publishedEventQuery(code, promoCode))
      .catch(notFoundIfMissing)
    if (page.event.slug !== slug) {
      throw redirect({
        to: '/events/$slug',
        params: { slug: page.event.slug },
        search: { code: promoCode },
        statusCode: 301,
      })
    }
    return { title: page.event.title, preview: page.linkPreview }
  },
  head: ({ loaderData }) => (loaderData ? linkPreviewHead(loaderData) : {}),
  component: PublicEventPage,
})

function PublicEventPage() {
  const { slug } = Route.useParams()
  const { code: promoCode } = Route.useSearch()
  const { data } = useSuspenseQuery(publishedEventQuery(shortCodeOf(slug) ?? '', promoCode))
  return <PublicEvent page={data} promoCode={promoCode} />
}
