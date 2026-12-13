import { createFileRoute, lazyRouteComponent, notFound } from '@tanstack/react-router'

/**
 * A live reference of the tokens and ui components, in dev only. Production builds
 * see `DEV` as false: the route answers 404 and the page's import is dropped from the bundle.
 */
export const Route = createFileRoute('/design-system')({
  ssr: true,
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound()
  },
  component: import.meta.env.DEV
    ? lazyRouteComponent(() => import('#/dev/design-system'))
    : () => null,
})
