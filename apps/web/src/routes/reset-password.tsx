import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { authClient, authErrorCode } from '#/auth/auth-client'
import { Button } from '#/components/ui/button'
import { redirectSearch } from '#/lib/redirect'
import { AuthCard, AuthForm, PasswordField, useAuthForm } from '#/modules/identity/auth-card'
import { m } from '#/paraglide/messages'

const linkSearch = z.object({
  token: z.string().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
})

/**
 * Landing page for the emailed reset link. Better Auth checks the link and
 * redirects here with `?token=` when it works or `?error=INVALID_TOKEN` when not.
 * `redirect`: the same-site path to go back to once signed in with the new password.
 */
export const Route = createFileRoute('/reset-password')({
  ssr: 'data-only',
  validateSearch: (search: Record<string, unknown>) => ({
    ...linkSearch.parse(search),
    ...redirectSearch(search),
  }),
  component: ResetPassword,
})

function ResetPassword() {
  const { token, error, ...back } = Route.useSearch()

  if (!token || error) {
    return (
      <AuthCard
        title={m.auth_link_invalid_title()}
        description={m.auth_reset_link_invalid_description()}
      >
        <Button asChild size="lg">
          <Link to="/forgot-password" search={back}>
            {m.auth_request_new_link()}
          </Link>
        </Button>
      </AuthCard>
    )
  }

  return <NewPasswordForm token={token} back={back} />
}

function NewPasswordForm({
  token,
  back,
}: {
  token: string
  back: ReturnType<typeof redirectSearch>
}) {
  const navigate = useNavigate()
  const [changed, setChanged] = useState(false)
  const form = useAuthForm(async (data) => {
    const { error } = await authClient.resetPassword({
      newPassword: String(data.get('password')),
      token,
    })
    if (authErrorCode(error) === 'INVALID_TOKEN') {
      // The same page Better Auth redirects to for a link that no longer works.
      await navigate({ to: '/reset-password', search: { ...back, error: 'INVALID_TOKEN' } })
    } else if (error) {
      return m.auth_something_wrong()
    } else {
      setChanged(true)
    }
    return null
  })

  if (changed) {
    return (
      <AuthCard
        title={m.auth_password_changed_title()}
        description={m.auth_password_changed_description()}
      >
        <Button asChild size="lg">
          <Link to="/sign-in" search={back}>
            {m.auth_sign_in()}
          </Link>
        </Button>
      </AuthCard>
    )
  }

  return (
    <AuthCard title={m.auth_reset_password_title()}>
      <AuthForm
        form={form}
        submitLabel={m.auth_reset_password()}
        pendingLabel={m.auth_resetting_password()}
      >
        <PasswordField isNew label={m.auth_new_password()} />
      </AuthForm>
    </AuthCard>
  )
}
