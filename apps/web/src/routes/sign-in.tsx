import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { type AuthClientError, authClient } from '#/auth/auth-client'
import { Button } from '#/components/ui/button'
import { redirectSearch } from '#/lib/redirect'
import {
  AuthCard,
  AuthForm,
  EmailField,
  PasswordField,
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
          <Link to="/sign-up" search={search}>
            {m.auth_create_account()}
          </Link>
        </span>
      }
    >
      {byCode ? (
        <>
          <CodeSignIn onSignedIn={finishSignIn} />
          <Button type="button" variant="link" onClick={() => setByCode(false)}>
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
  const form = useAuthForm(async (data) => {
    const { error } = await authClient.signIn.email({
      email: String(data.get('email')),
      password: String(data.get('password')),
    })
    if (error) return signInError(error)
    await finishSignIn()
    return null
  })

  return (
    <>
      <AuthForm form={form} submitLabel={m.auth_sign_in()} pendingLabel={m.auth_signing_in()}>
        <EmailField />
        <PasswordField />
      </AuthForm>
      <div className="flex flex-wrap justify-center">
        <Button type="button" variant="link" disabled={form.pending} onClick={onUseCode}>
          {m.auth_use_code()}
        </Button>
        <Button asChild variant="link">
          <Link to="/forgot-password" search={search}>
            {m.auth_forgot_password_link()}
          </Link>
        </Button>
      </div>
    </>
  )
}
