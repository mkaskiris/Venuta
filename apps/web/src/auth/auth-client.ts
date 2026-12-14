import {
  emailOTPClient,
  inferOrgAdditionalFields,
  organizationClient,
} from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { ac, memberRoles } from '#/auth/roles'
import type { Auth, HookErrorCode } from './auth.server'

export const authClient = createAuthClient({
  plugins: [
    emailOTPClient(),
    organizationClient({ ac, roles: memberRoles, schema: inferOrgAdditionalFields<Auth>() }),
  ],
})

/** Every code a Better Auth call can fail with: the plugins' and our hooks'. */
export type AuthErrorCode = keyof typeof authClient.$ERROR_CODES | HookErrorCode

/** The `error` a Better Auth client call returns, as far as our messages read it. */
export type AuthClientError = { status: number; code?: string | undefined }

/** The error's code, typed so a misspelled `case` on it fails to compile. */
export function authErrorCode(error: AuthClientError | null) {
  // Better Auth types `code` as string; anything outside the union falls to a switch's default.
  return error?.code as AuthErrorCode | undefined
}
