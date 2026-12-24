import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { authClient } from '#/auth/auth-client'
import { redirectSearch } from '#/lib/redirect'
import { AuthCard, AuthForm, EmailField, useAuthForm } from '#/modules/identity/auth-card'
import { m } from '#/paraglide/messages'

/** `redirect`: the same-site path to go back to once signed in; the emailed link carries it too. */
export const Route = createFileRoute('/forgot-password')({
  ssr: 'data-only',
  validateSearch: redirectSearch,
  component: ForgotPassword,
})

function ForgotPassword() {
  const search = Route.useSearch()
  const router = useRouter()
  const [sent, setSent] = useState(false)
  const form = useAuthForm(async (data) => {
    // Better Auth answers the same for every address, and so does this page.
    const { error } = await authClient.requestPasswordReset({
      email: String(data.get('email')),
      redirectTo: router.buildLocation({ to: '/reset-password', search }).href,
    })
    if (error) return error.status === 429 ? m.auth_too_many_attempts() : m.auth_something_wrong()
    setSent(true)
    return null
  })

  const backToSignIn = (
    <Link to="/sign-in" search={search}>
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
