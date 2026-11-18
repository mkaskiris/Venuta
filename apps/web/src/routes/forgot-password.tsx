import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { authClient } from '#/auth/auth-client'
import { AuthCard, AuthForm, EmailField, useAuthForm } from '#/modules/identity/auth-card'
import { m } from '#/paraglide/messages'

export const Route = createFileRoute('/forgot-password')({
  ssr: 'data-only',
  component: ForgotPassword,
})

function ForgotPassword() {
  const [sent, setSent] = useState(false)
  const form = useAuthForm(async (data) => {
    // Better Auth answers the same for every address, and so does this page.
    const { error } = await authClient.requestPasswordReset({
      email: String(data.get('email')),
      redirectTo: '/reset-password',
    })
    if (error) return error.status === 429 ? m.auth_too_many_attempts() : m.auth_something_wrong()
    setSent(true)
    return null
  })

  const backToSignIn = (
    <Link to="/sign-in" className="underline">
      {m.auth_back_to_sign_in()}
    </Link>
  )

  if (sent) {
    return (
      <AuthCard
        title={m.auth_check_email_title()}
        description={m.auth_reset_requested_description()}
        footer={backToSignIn}
      />
    )
  }

  return (
    <AuthCard
      title={m.auth_forgot_password_title()}
      description={m.auth_forgot_password_description()}
      footer={backToSignIn}
    >
      <AuthForm
        form={form}
        submitLabel={m.auth_send_reset_link()}
        pendingLabel={m.auth_sending_reset_link()}
      >
        <EmailField />
      </AuthForm>
    </AuthCard>
  )
}
