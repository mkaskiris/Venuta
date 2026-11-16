import { organizationClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { ac, memberRoles } from './org-roles'

export const authClient = createAuthClient({
  plugins: [organizationClient({ ac, roles: memberRoles })],
})

/** The `error` a Better Auth client call returns, as far as our messages read it. */
export type AuthClientError = { status: number; code?: string | undefined }
