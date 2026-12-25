import { createFileRoute, redirect } from '@tanstack/react-router'

/** An Event's tickets page before My tickets. Emails already sent, and open Checkouts, link here. */
export const Route = createFileRoute('/your-events/$slug')({
  ssr: true,
  validateSearch: (search): { orderId?: string } =>
    typeof search.orderId === 'string' ? { orderId: search.orderId } : {},
  beforeLoad: ({ params: { slug }, search: { orderId } }) => {
    throw redirect({
      to: '/my-tickets',
      search: { event: slug, ...(orderId ? { orderId } : {}) },
      statusCode: 301,
    })
  },
})
