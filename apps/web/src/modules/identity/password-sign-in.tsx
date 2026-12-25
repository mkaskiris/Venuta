import { Link } from '@tanstack/react-router'
import { type AuthClientError, authClient } from '#/auth/auth-client'
import { Button } from '#/components/ui/button'
import { m } from '#/paraglide/messages'
import { AuthEmailField, AuthForm, PasswordField, useAuthForm } from './auth-card'

/** Sign-in errors, worded so they don't reveal whether an address has an account. */
function signInError(error: AuthClientError) {
  switch (error.status) {
    case 401:
      return m.auth_wrong_credentials()
    case 429:
      return m.auth_too_many_attempts()
    default:
      return m.auth_something_wrong()
  }
}

/**
 * Signs in with a password. `redirect` is the same-site path that resetting it leads back to, and
 * `onType` gets the email as typed, for a caller that keeps it when this form goes away.
 */
export function PasswordSignIn({
  email,
  redirect,
  onType,
  onUseCode,
  onSignedIn,
}: {
  email?: string
  redirect: string | undefined
  onType?: (email: string) => void
  onUseCode: () => void
  onSignedIn: () => Promise<void>
}) {
  const form = useAuthForm(async (data) => {
    const { error } = await authClient.signIn.email({
      email: String(data.get('email')),
      password: String(data.get('password')),
    })
    if (error) return signInError(error)
    await onSignedIn()
    return null
  })

  return (
    <div className="grid gap-4">
      <AuthForm form={form} submitLabel={m.auth_sign_in()} pendingLabel={m.auth_signing_in()}>
        <AuthEmailField
          autoComplete="username"
          defaultValue={email}
          onChange={(change) => onType?.(change.target.value)}
        />
        <PasswordField />
      </AuthForm>
      <div className="flex flex-wrap justify-center">
        <Button type="button" variant="link" disabled={form.pending} onClick={onUseCode}>
          {m.auth_use_code()}
        </Button>
        <Button asChild variant="link">
          <Link to="/forgot-password" search={{ redirect }}>
            {m.auth_forgot_password_link()}
          </Link>
        </Button>
      </div>
    </div>
  )
}
