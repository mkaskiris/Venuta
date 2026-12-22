import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { isCode } from '#/lib/orpc-errors'
import { publishedEventQuery } from '#/modules/event/event.queries'
import { PublicEvent } from '#/modules/event/public-event'

/**
 * A Published or Cancelled Event's public page, for anyone. Only the short code after the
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
  head: ({ loaderData }) => ({
    meta: loaderData ? [{ title: `${loaderData.title} · Venuta` }] : [],
  }),
  component: PublicEventPage,
})

function PublicEventPage() {
  const { slug } = Route.useParams()
  const { data } = useSuspenseQuery(publishedEventQuery(shortCodeOf(slug) ?? ''))
  return <PublicEvent page={data} />
}
