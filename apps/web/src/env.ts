import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

export const env = createEnv({
  server: {
    SERVER_URL: z.url().optional(),
    /** Postgres connection string (local docker-compose; Hyperdrive later). */
    DATABASE_URL: z.string().min(1),
    /** Public app URL; verification links point here. */
    BETTER_AUTH_URL: z.url(),
    BETTER_AUTH_SECRET: z.string().min(32),
    /** Local Mailpit inbox. Unset where no Mailer exists yet (sending then throws). */
    MAILPIT_URL: z.url().optional(),
    STRIPE_SECRET_KEY: z.string().min(1).optional(),
    /** Signs deliveries to the Connect webhook endpoint; unset, the endpoint answers 404. */
    STRIPE_WEBHOOK_SECRET: z.string().min(1).optional(),
  },

  /**
   * The prefix that client-side variables must have. This is enforced both at
   * a type-level and at runtime.
   */
  clientPrefix: 'VITE_',

  client: {
    VITE_APP_TITLE: z.string().min(1).optional(),
  },

  /**
   * Server vars come from `process.env`: on Workers, `nodejs_compat` (compat
   * date >= 2025-04-01) populates it from vars and secrets, and locally the
   * Cloudflare Vite plugin from the shell's environment. `import.meta.env` only holds
   * the `VITE_` vars Vite inlines. Copied, because `emptyStringAsUndefined`
   * deletes keys from the object it is given.
   */
  runtimeEnv: {
    ...(typeof process === 'undefined' ? {} : process.env),
    ...import.meta.env,
  },

  /**
   * By default, this library will feed the environment variables directly to
   * the Zod validator.
   *
   * This means that if you have an empty string for a value that is supposed
   * to be a number (e.g. `PORT=` in a ".env" file), Zod will incorrectly flag
   * it as a type mismatch violation. Additionally, if you have an empty string
   * for a value that is supposed to be a string with a default value (e.g.
   * `DOMAIN=` in an ".env" file), the default value will never be applied.
   *
   * In order to solve these issues, we recommend that all new projects
   * explicitly specify this option as true.
   */
  emptyStringAsUndefined: true,
})
