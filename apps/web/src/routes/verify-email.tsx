import { createFileRoute, Link } from '@tanstack/react-router'
import { Button } from '#/components/ui/button'
import { AuthCard } from '#/modules/identity/auth-card'
import { m } from '#/paraglide/messages'

/** Landing page for the emailed verification link; Better Auth adds `?error=` when it fails. */
export const Route = createFileRoute('/verify-email')({
  ssr: 'data-only',
  validateSearch: (search: Record<string, unknown>): { error?: string } =>
    typeof search.error === 'string' ? { error: search.error } : {},
  component: VerifyEmail,
})

function VerifyEmail() {
  const { error } = Route.useSearch()

  if (error) {
    return (
      <AuthCard
        title={m.auth_link_invalid_title()}
        description={m.auth_link_invalid_description()}
        footer={
          <Link to="/sign-up" className="underline">
            {m.auth_back_to_sign_up()}
          </Link>
        }
      />
    )
  }

  return (
    <AuthCard title={m.auth_verified_title()} description={m.auth_verified_description()}>
      <Button asChild className="w-full">
        <Link to="/sign-in">{m.auth_sign_in()}</Link>
      </Button>
    </AuthCard>
  )
}
