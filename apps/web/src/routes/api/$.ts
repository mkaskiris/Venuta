import { createFileRoute } from '@tanstack/react-router'

import { createORPCContext } from '#/orpc/context'
import { createOpenAPIHandler } from '#/orpc/handlers'
import router from '#/orpc/router'

const handler = createOpenAPIHandler(router)

async function handle({ request }: { request: Request }) {
  const { response } = await handler.handle(request, {
    prefix: '/api',
    context: createORPCContext(request.headers),
  })

  return response ?? new Response('Not Found', { status: 404 })
}

export const Route = createFileRoute('/api/$')({
  server: {
    handlers: {
      HEAD: handle,
      GET: handle,
      POST: handle,
      PUT: handle,
      PATCH: handle,
      DELETE: handle,
    },
  },
})
