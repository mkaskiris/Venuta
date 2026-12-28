import { findPublishedEvent } from '@venuta/core'
import { shortCodeOf } from '@venuta/core/rules'
import { eventPicture, eventPicturePath } from '#/modules/event/link-preview.server'
import type { RequestScope } from '#/request-scope.server'

/**
 * The picture of the Published or Cancelled Event that `slug`'s short code finds, for anyone. Only
 * the address of its current version answers with it, as that may be cached for good; any other leads there.
 */
export async function eventPictureResponse(
  scope: Pick<RequestScope, 'getDb' | 'imageUrl'>,
  slug: string,
  { pathname, search }: URL,
) {
  const code = shortCodeOf(slug)
  const event = code && (await findPublishedEvent(scope.getDb(), code))
  if (!event) return new Response('Not Found', { status: 404 })
  const picture = eventPicture(scope, event)
  const path = eventPicturePath(event.slug, picture)
  if (path !== `${pathname}${search}`) {
    return new Response(null, {
      status: 302,
      headers: { location: path, 'cache-control': 'no-store' },
    })
  }
  // Loaded only here: the drawing's fonts and WebAssembly are large, and run only on Workers.
  const { drawEventPicture } = await import('#/modules/event/event-picture.server')
  return new Response(await drawEventPicture(picture), {
    headers: {
      'content-type': 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
    },
  })
}
