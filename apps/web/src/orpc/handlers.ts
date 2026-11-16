import { SmartCoercionPlugin } from '@orpc/json-schema'
import { OpenAPIHandler } from '@orpc/openapi/fetch'
import { OpenAPIReferencePlugin } from '@orpc/openapi/plugins'
import { ORPCError, onError } from '@orpc/server'
import { RPCHandler, type RPCHandlerOptions } from '@orpc/server/fetch'
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4'
import type { ORPCContext } from './procedures'
import { HealthSchema } from './router/health'

/** A router either handler serves: the app's, or a test's. */
type AppRouter = ConstructorParameters<typeof RPCHandler<ORPCContext>>[0]

type ClientInterceptor = NonNullable<RPCHandlerOptions<ORPCContext>['clientInterceptors']>[number]

/**
 * Logs bugs: errors a procedure throws that aren't `ORPCError`s, which oRPC
 * answers with a 500. An `ORPCError` is an expected outcome (signed out, not
 * found, invalid input, a business error) and its status is in the request log.
 */
const logBugs: ClientInterceptor = onError((error, { path }) => {
  if (error instanceof ORPCError) return
  console.error(`oRPC procedure ${path.join('.')} failed:`, error)
})

/** Serves `router` at /api/rpc for the app's own oRPC client. */
export function createRPCHandler(router: AppRouter): RPCHandler<ORPCContext> {
  return new RPCHandler(router, { clientInterceptors: [logBugs] })
}

/** Serves `router` as REST at /api, with its OpenAPI reference. */
export function createOpenAPIHandler(router: AppRouter): OpenAPIHandler<ORPCContext> {
  return new OpenAPIHandler(router, {
    clientInterceptors: [logBugs],
    plugins: [
      new SmartCoercionPlugin({
        schemaConverters: [new ZodToJsonSchemaConverter()],
      }),
      new OpenAPIReferencePlugin({
        schemaConverters: [new ZodToJsonSchemaConverter()],
        specGenerateOptions: {
          info: {
            title: 'Venuta API',
            version: '1.0.0',
          },
          commonSchemas: {
            Health: { schema: HealthSchema },
            UndefinedError: { error: 'UndefinedError' },
          },
          security: [{ bearerAuth: [] }],
          components: {
            securitySchemes: {
              bearerAuth: {
                type: 'http',
                scheme: 'bearer',
              },
            },
          },
        },
        docsConfig: {
          authentication: {
            securitySchemes: {
              bearerAuth: {
                token: 'default-token',
              },
            },
          },
        },
      }),
    ],
  })
}
