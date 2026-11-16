import { createFileRoute } from '@tanstack/react-router'
import { createORPCContext } from '#/orpc/context'
import { createRPCHandler } from '#/orpc/handlers'
import router from '#/orpc/router'

const handler = createRPCHandler(router)

async function handle({ request }: { request: Request }) {
  const { response } = await handler.handle(request, {
    prefix: '/api/rpc',
    context: createORPCContext(request.headers),
  })

  return response ?? new Response('Not Found', { status: 404 })
}

export const Route = createFileRoute('/api/rpc/$')({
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
