import * as z from 'zod'
import { base } from '#/orpc/procedures'

export const HealthSchema = z.object({
  status: z.literal('ok'),
  /** Release tag in production, commit SHA elsewhere. Set by CI at build time. */
  version: z.string(),
  commit: z.string(),
})

/** GET /api/health — used by CI smoke tests to confirm which build is live. */
export const health = base
  .route({ method: 'GET', path: '/health' })
  .output(HealthSchema)
  .handler(() => ({
    status: 'ok' as const,
    version: import.meta.env.VITE_APP_VERSION ?? 'dev',
    commit: import.meta.env.VITE_APP_COMMIT ?? 'local',
  }))
