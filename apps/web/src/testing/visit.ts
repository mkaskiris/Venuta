import { createRequestHandler, defaultRenderHandler } from '@tanstack/react-router/ssr/server'
import type { ORPCContext } from '#/orpc/procedures'
import { runInRequestScope } from '#/request-scope.server'
import { getRouter } from '#/router'
import { testBaseUrl } from '#/testing/auth'

/**
 * The headers of the visit under way. Start keeps the request in storage only its own server entry
 * can fill, and Vitest runs without it, so a test that visits mocks `getRequestHeaders` with these.
 */
export const visitHeaders = { current: new Headers() }

/** The app's response to a visit to `path`, through its router. */
export function visit(path: string, context: ORPCContext, origin = testBaseUrl) {
  visitHeaders.current = context.headers
  const handle = createRequestHandler({
    createRouter: getRouter,
    request: new Request(`${origin}${path}`, { headers: context.headers }),
  })
  return runInRequestScope({ ...context, close: async () => {} }, () =>
    handle(defaultRenderHandler),
  )
}
