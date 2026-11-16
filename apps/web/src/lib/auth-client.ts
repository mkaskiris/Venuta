import { organizationClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { ac, memberRoles } from './org-roles'

export const authClient = createAuthClient({
  plugins: [organizationClient({ ac, roles: memberRoles })],
})
