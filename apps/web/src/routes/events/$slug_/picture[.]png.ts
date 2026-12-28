import { createFileRoute } from '@tanstack/react-router'
import { eventPictureResponse } from '#/modules/event/event-picture-response.server'
import { currentRequestScope } from '#/request-scope.server'

/** The picture other apps show with a link to the Event or to someone on its line-up. */
export const Route = createFileRoute('/events/$slug_/picture.png')({
  server: {
    handlers: {
      GET: ({ request, params: { slug } }) =>
        eventPictureResponse(currentRequestScope(), slug, new URL(request.url)),
    },
  },
})
