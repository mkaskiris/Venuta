import { createFileRoute, redirect } from '@tanstack/react-router'

/** My tickets' first address. */
export const Route = createFileRoute('/your-events/')({
  ssr: true,
  beforeLoad: () => {
    throw redirect({ to: '/my-tickets', statusCode: 301 })
  },
})
