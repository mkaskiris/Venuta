import { useState } from 'react'
import { authClient, authErrorCode } from '#/auth/auth-client'
import { TextField } from '#/components/text-field'
import { Button } from '#/components/ui/button'
import { m } from '#/paraglide/messages'
import { AuthForm, EmailField, useAuthForm } from './auth-card'

/** Signs in with an emailed code, which creates a Person for a new address. */
export function CodeSignIn({
  confirmLabel,
  onSignedIn,
}: {
  confirmLabel?: string | undefined
  onSignedIn: (email: string) => Promise<void>
}) {
  const [{ email, sent }, setDelivery] = useState({ email: '', sent: false })
  return sent ? (
    <ConfirmCode
      email={email}
      confirmLabel={confirmLabel}
      onBack={() => setDelivery({ email, sent: false })}
      onSignedIn={() => onSignedIn(email)}
    />
  ) : (
    <RequestCode email={email} onSent={(address) => setDelivery({ email: address, sent: true })} />
  )
}

/** `onType` gets the email as typed, for a caller that keeps it when this form goes away. */
export function RequestCode({
  email,
  onType,
  onSent,
}: {
  email: string
  onType?: (email: string) => void
  onSent: (email: string) => void
}) {
  const form = useAuthForm(async (data) => {
    const address = String(data.get('email')).trim()
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email: address,
      type: 'sign-in',
    })
    if (error?.status === 400) return m.auth_invalid_email()
    if (authErrorCode(error) === 'TOO_MANY_SIGN_IN_CODES') return m.auth_too_many_codes()
    if (error) return error.status === 429 ? m.auth_too_many_attempts() : m.auth_something_wrong()
    onSent(address)
    return null
  })

  return (
    <AuthForm form={form} submitLabel={m.auth_send_code()} pendingLabel={m.auth_sending_code()}>
      <EmailField defaultValue={email} onChange={(change) => onType?.(change.target.value)} />
    </AuthForm>
  )
}

export function ConfirmCode({
  email,
  confirmLabel = m.auth_sign_in(),
  onBack,
  onSignedIn,
}: {
  email: string
  confirmLabel?: string | undefined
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
      <AuthForm form={form} submitLabel={confirmLabel} pendingLabel={m.auth_signing_in()}>
        <p className="text-sm text-muted-foreground wrap-anywhere">{m.auth_code_sent({ email })}</p>
        <TextField
          name="otp"
          label={m.auth_code()}
          size="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
        />
      </AuthForm>
      <Button type="button" variant="link" disabled={form.pending} onClick={onBack}>
        {m.auth_code_start_over()}
      </Button>
    </div>
  )
}
