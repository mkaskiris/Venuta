import { SmartCoercionPlugin } from '@orpc/json-schema'
import { OpenAPIHandler } from '@orpc/openapi/fetch'
import { OpenAPIReferencePlugin } from '@orpc/openapi/plugins'
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4'
import type { ORPCContext } from './procedures'
import { HealthSchema } from './router/health'

/** A router the handler serves. */
type AppRouter = ConstructorParameters<typeof OpenAPIHandler<ORPCContext>>[0]

/** Serves `router` as REST at /api, with its OpenAPI reference. */
export function createOpenAPIHandler(router: AppRouter): OpenAPIHandler<ORPCContext> {
  return new OpenAPIHandler(router, {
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
