import { createFileRoute } from '@tanstack/react-router'
import { currentRequestScope } from '#/request-scope.server'

const handle = ({ request }: { request: Request }) =>
  currentRequestScope().getAuth().handler(request)

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
    },
  },
})
