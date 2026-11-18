import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'
import { runInRequestScope } from '#/lib/request-scope.server'
import { requestScopeFromEnv } from '#/lib/request-scope-from-env.server'

/**
 * Gives every server request its own scope (one lazily opened database
 * connection and auth instance) and closes it once the response is ready:
 * after the response via `waitUntil` on Workers, before it elsewhere.
 * Note: work that outlives `next()` (e.g. streamed SSR) must not use the scope.
 */
const requestScope = createMiddleware().server(async ({ next }) => {
  const scope = requestScopeFromEnv()
  try {
    return await runInRequestScope(scope, () => next())
  } finally {
    await closeAfterResponse(scope.close())
  }
})

async function closeAfterResponse(closing: Promise<void>) {
  const done = closing.catch((error) => console.error('Closing the request scope failed', error))
  try {
    const { waitUntil } = await import('cloudflare:workers')
    waitUntil(done)
  } catch {
    await done
  }
}

/**
 * Start's default CSRF check for server functions. Start only adds it when no
 * request middleware is configured, so it's listed here explicitly.
 */
const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' })

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, requestScope],
}))
