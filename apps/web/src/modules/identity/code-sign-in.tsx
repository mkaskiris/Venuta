import { useState } from 'react'
import { authClient, authErrorCode } from '#/auth/auth-client'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { m } from '#/paraglide/messages'
import { AuthForm, EmailField, useAuthForm } from './auth-card'

export function CodeSignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [{ email, sent }, setDelivery] = useState({ email: '', sent: false })
  const request = useAuthForm(async (data) => {
    const address = String(data.get('email')).trim()
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email: address,
      type: 'sign-in',
    })
    if (error?.status === 400) return m.auth_invalid_email()
    if (authErrorCode(error) === 'TOO_MANY_SIGN_IN_CODES') return m.auth_too_many_codes()
    if (error) return error.status === 429 ? m.auth_too_many_attempts() : m.auth_something_wrong()
    setDelivery({ email: address, sent: true })
    return null
  })

  if (sent) {
    return (
      <ConfirmCode
        email={email}
        onBack={() => setDelivery({ email, sent: false })}
        onSignedIn={onSignedIn}
      />
    )
  }

  return (
    <AuthForm form={request} submitLabel={m.auth_send_code()} pendingLabel={m.auth_sending_code()}>
      <EmailField defaultValue={email} />
    </AuthForm>
  )
}

function ConfirmCode({
  email,
  onBack,
  onSignedIn,
}: {
  email: string
  onBack: () => void
  onSignedIn: () => Promise<void>
}) {
  const form = useAuthForm(async (data) => {
    const { error } = await authClient.signIn.emailOtp({ email, otp: String(data.get('otp')) })
    if (error) {
      switch (authErrorCode(error)) {
        case 'INVALID_OTP':
        case 'OTP_EXPIRED':
          return m.auth_invalid_code()
        case 'TOO_MANY_ATTEMPTS':
          return m.auth_too_many_attempts()
        default:
          return error.status === 429 ? m.auth_too_many_attempts() : m.auth_something_wrong()
      }
    }
    await onSignedIn()
    return null
  })

  return (
    <div className="grid gap-2">
      <AuthForm form={form} submitLabel={m.auth_sign_in()} pendingLabel={m.auth_signing_in()}>
        <p className="text-sm text-muted-foreground wrap-anywhere">{m.auth_code_sent({ email })}</p>
        <div className="space-y-2">
          <Label htmlFor="otp">{m.auth_code()}</Label>
          <Input
            id="otp"
            name="otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
          />
        </div>
      </AuthForm>
      <Button type="button" variant="link" disabled={form.pending} onClick={onBack}>
        {m.auth_code_start_over()}
      </Button>
    </div>
  )
}
