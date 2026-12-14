import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { type AuthClientError, authClient } from '#/auth/auth-client'
import { Button } from '#/components/ui/button'
import { redirectSearch } from '#/lib/redirect'
import {
  AuthCard,
  AuthForm,
  type Credentials,
  EmailField,
  isEmailNotVerified,
  PasswordField,
  ResendVerification,
  useAuthForm,
  useFinishSignIn,
} from '#/modules/identity/auth-card'
import { CodeSignIn } from '#/modules/identity/code-sign-in'
import { m } from '#/paraglide/messages'

/** `redirect`: the same-site path to go back to once signed in, such as an Event's page. */
export const Route = createFileRoute('/sign-in')({
  ssr: 'data-only',
  validateSearch: redirectSearch,
  component: SignIn,
})

/** Sign-in errors, worded so they don't reveal whether an address has an account. */
function signInError(error: AuthClientError) {
  if (isEmailNotVerified(error)) return m.auth_verify_first()
  switch (error.status) {
    case 401:
      return m.auth_wrong_credentials()
    case 429:
      return m.auth_too_many_attempts()
    default:
      return m.auth_something_wrong()
  }
}

function SignIn() {
  const search = Route.useSearch()
  const finishSignIn = useFinishSignIn(search.redirect)
  const [byCode, setByCode] = useState(false)
  return (
    <AuthCard
      title={m.auth_sign_in_title()}
      footer={
        <span>
          {m.auth_new_here()}{' '}
          <Link to="/sign-up" search={search} className="underline">
            {m.auth_create_account()}
          </Link>
        </span>
      }
    >
      {byCode ? (
        <>
          <CodeSignIn onSignedIn={finishSignIn} />
          <Button type="button" variant="outline" onClick={() => setByCode(false)}>
            {m.auth_use_password()}
          </Button>
        </>
      ) : (
        <PasswordSignIn onUseCode={() => setByCode(true)} />
      )}
    </AuthCard>
  )
}

function PasswordSignIn({ onUseCode }: { onUseCode: () => void }) {
  const search = Route.useSearch()
  const finishSignIn = useFinishSignIn(search.redirect)
  // Kept for resending the verification email, which takes the password.
  const [unverified, setUnverified] = useState<Credentials | null>(null)
  const form = useAuthForm(async (data) => {
    const credentials = { email: String(data.get('email')), password: String(data.get('password')) }
    setUnverified(null)
    // An unverified Person is sent a fresh link (sendOnSignIn).
    const { error } = await authClient.signIn.email(credentials)
    if (error) {
      if (isEmailNotVerified(error)) setUnverified(credentials)
      return signInError(error)
    }
    await finishSignIn()
    return null
  })

  return (
    <>
      <div className="space-y-4">
        <AuthForm form={form} submitLabel={m.auth_sign_in()} pendingLabel={m.auth_signing_in()}>
          <EmailField />
          <PasswordField />
        </AuthForm>
        <Link to="/forgot-password" className="block text-sm underline">
          {m.auth_forgot_password_link()}
        </Link>
        {unverified ? (
          <ResendVerification credentials={unverified} redirect={search.redirect} />
        ) : null}
      </div>
      <Button type="button" variant="outline" disabled={form.pending} onClick={onUseCode}>
        {m.auth_use_code()}
      </Button>
    </>
  )
}
