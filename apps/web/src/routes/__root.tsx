import { TanStackDevtools } from '@tanstack/react-devtools'
import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  HeadContent,
  ScriptOnce,
  Scripts,
  useMatches,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { useEffect } from 'react'
import { AppHeader } from '#/components/app-header'
import { holdEarlyPresses } from '#/components/early-presses'
import { recoverLostFocus } from '#/components/recover-focus'
import { orpc } from '#/orpc/client'
import { getLocale } from '#/paraglide/runtime'
import PostHogProvider from '../integrations/posthog/provider'
import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'
import appCss from '../styles.css?url'

interface MyRouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  beforeLoad: async () => {
    // Other redirect strategies are possible; see
    // https://github.com/TanStack/router/tree/main/examples/react/i18n-paraglide#offline-redirect
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('lang', getLocale())
    }
  },

  loader: async ({ context, params }) => {
    // Render the public header with the right account on the first paint.
    if (typeof document === 'undefined' && !('orgSlug' in params)) {
      await context.queryClient.prefetchQuery(orpc.me.queryOptions())
    }
  },

  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Venuta',
      },
    ],
    links: [
      { rel: 'icon', type: 'image/svg+xml', href: '/venuta.svg' },
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
})

// A held key repeats, and a repeat presses again whatever got the focus or opened meanwhile.
function ignoreHeldPress(event: KeyboardEvent) {
  if (!event.repeat || !(event.target instanceof Element)) return
  const { key, target } = event
  const pressesAgain =
    key === 'Escape' ||
    (key === 'Enter' && !(target instanceof HTMLTextAreaElement)) ||
    (key === ' ' && target.closest('button, [role=menuitem]'))
  if (pressesAgain) event.preventDefault()
}

function RootDocument({ children }: { children: React.ReactNode }) {
  // A Draft's preview is under its Org, but shows the public page.
  const organizing = useMatches({
    select: (matches) => {
      const routeId = matches.at(-1)?.routeId
      return routeId?.startsWith('/orgs/') && !routeId.endsWith('/preview')
    },
  })
  // e2e waits on this before its first click.
  useEffect(() => {
    document.documentElement.dataset.hydrated = ''
  }, [])
  useEffect(recoverLostFocus, [])
  useEffect(() => {
    // On the window, before Radix's own listener on the document, which skips a prevented key.
    window.addEventListener('keydown', ignoreHeldPress, { capture: true })
    return () => window.removeEventListener('keydown', ignoreHeldPress, { capture: true })
  }, [])
  useEffect(() => {
    // In a new task: the page's own content isn't live yet during this effect.
    const playing = setTimeout(() => window.playEarlyPresses?.())
    return () => clearTimeout(playing)
  }, [])

  return (
    <html lang={getLocale()}>
      <head>
        <ScriptOnce>{`(${holdEarlyPresses})()`}</ScriptOnce>
        <HeadContent />
      </head>
      <body data-glow={organizing ? 'top' : undefined}>
        <PostHogProvider>
          <AppHeader />
          {children}
          <TanStackDevtools
            config={{
              position: 'bottom-right',
            }}
            plugins={[
              {
                name: 'Tanstack Router',
                render: <TanStackRouterDevtoolsPanel />,
              },
              TanStackQueryDevtools,
            ]}
          />
        </PostHogProvider>
        <Scripts />
      </body>
    </html>
  )
}
