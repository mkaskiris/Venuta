import { createFileRoute, Link } from '@tanstack/react-router'
import { profileLimits } from '@venuta/core/rules'
import { useState } from 'react'
import { authClient } from '#/auth/auth-client'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import {
  AuthCard,
  AuthForm,
  type Credentials,
  EmailField,
  PasswordField,
  ResendVerification,
  useAuthForm,
} from '#/modules/identity/auth-card'
import { m } from '#/paraglide/messages'

export const Route = createFileRoute('/sign-up')({ ssr: 'data-only', component: SignUp })

function SignUp() {
  // Kept for resending the verification email, which takes the password.
  const [signedUp, setSignedUp] = useState<Credentials | null>(null)
  const form = useAuthForm(async (data) => {
    const credentials = { email: String(data.get('email')), password: String(data.get('password')) }
    const { error } = await authClient.signUp.email({
      name: String(data.get('name')),
      ...credentials,
      callbackURL: '/verify-email',
    })
    // A verified address gets the same answer as a new one (the owner is emailed).
    if (error) return error.status === 429 ? m.auth_too_many_attempts() : m.auth_sign_up_failed()
    setSignedUp(credentials)
    return null
  })

  if (signedUp) {
    return (
      <AuthCard
        title={m.auth_check_email_title()}
        description={m.auth_check_email_description({ email: signedUp.email })}
        footer={
          <span>
            {m.auth_already_verified()}{' '}
            <Link to="/sign-in" className="underline">
              {m.auth_sign_in()}
            </Link>
          </span>
        }
      >
        <ResendVerification credentials={signedUp} />
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title={m.auth_sign_up_title()}
      description={m.auth_sign_up_description()}
      footer={
        <span>
          {m.auth_have_account()}{' '}
          <Link to="/sign-in" className="underline">
            {m.auth_sign_in()}
          </Link>
        </span>
      }
    >
      <AuthForm form={form} submitLabel={m.auth_sign_up()} pendingLabel={m.auth_signing_up()}>
        <div className="space-y-2">
          <Label htmlFor="name">{m.auth_name()}</Label>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            maxLength={profileLimits.name}
            required
          />
        </div>
        <EmailField />
        <PasswordField isNew />
      </AuthForm>
    </AuthCard>
  )
}
