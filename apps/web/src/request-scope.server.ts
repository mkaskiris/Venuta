import { AsyncLocalStorage } from 'node:async_hooks'
import type { ImageStore, ImageUrl, Mailer, Payments } from '@venuta/core'
import { type Db, openRequestDb } from '@venuta/db'
import { type Auth, createAuth } from '#/auth/auth.server'

export interface RequestScopeConfig {
  databaseUrl: string
  mailer: Mailer
  imageStore: ImageStore
  imageUrl: ImageUrl
  payments: Payments
  baseUrl: string
  secret: string
}

/**
 * Per-request services. The database connection and auth instance are opened
 * on first use, shared by every handler in the request (auth routes, oRPC,
 * SSR), and closed by `close()`. Never reuse a scope across requests: on
 * Workers a connection can't outlive its request (Hyperdrive pools later).
 */
export interface RequestScope {
  getDb(): Db
  getAuth(): Auth
  mailer: Mailer
  imageStore: ImageStore
  imageUrl: ImageUrl
  payments: Payments
  /** Public origin of the app, e.g. http://localhost:3000. */
  baseUrl: string
  close(): Promise<void>
}

export function createRequestScope(config: RequestScopeConfig): RequestScope {
  let opened: { db: Db; auth: Auth; close: () => Promise<void> } | undefined
  function open() {
    if (!opened) {
      const { db, close } = openRequestDb(config.databaseUrl)
      opened = { db, auth: createAuth({ ...config, db }), close }
    }
    return opened
  }
  return {
    getDb: () => open().db,
    getAuth: () => open().auth,
    mailer: config.mailer,
    imageStore: config.imageStore,
    imageUrl: config.imageUrl,
    payments: config.payments,
    baseUrl: config.baseUrl,
    async close() {
      await opened?.close()
    },
  }
}

const scopes = new AsyncLocalStorage<RequestScope>()

/** Runs `fn` with `scope` as the current request's scope. */
export function runInRequestScope<T>(scope: RequestScope, fn: () => T): T {
  return scopes.run(scope, fn)
}

/** The current request's scope, set by the request middleware in src/start.ts. */
export function currentRequestScope(): RequestScope {
  const scope = scopes.getStore()
  if (!scope)
    throw new Error('No request scope: is the request middleware in src/start.ts registered?')
  return scope
}
