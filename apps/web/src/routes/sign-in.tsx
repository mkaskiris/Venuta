import { createFileRoute, Link } from '@tanstack/react-router'
import { Button } from '#/components/ui/button'
import { validateSignInSearch } from '#/lib/redirect'
import { AuthCard, useFinishSignIn } from '#/modules/identity/auth-card'
import { CodeSignIn } from '#/modules/identity/code-sign-in'
import { PasswordSignIn } from '#/modules/identity/password-sign-in'
import { m } from '#/paraglide/messages'

/** `redirect`: the same-site path to go back to once signed in, such as an Event's page. */
export const Route = createFileRoute('/sign-in')({
  ssr: 'data-only',
  validateSearch: validateSignInSearch,
  component: SignIn,
})

function SignIn() {
  const { redirect, method } = Route.useSearch()
  const navigate = Route.useNavigate()
  const finishSignIn = useFinishSignIn(redirect)
  const choose = (method?: 'code') =>
    void navigate({ search: { redirect, method }, replace: true, resetScroll: false })
  return (
    <AuthCard
      title={m.auth_sign_in_title()}
      footer={
        <span>
          {m.auth_new_here()}{' '}
          <Link to="/sign-up" search={{ redirect }}>
            {m.auth_create_account()}
          </Link>
        </span>
      }
    >
      {method === 'code' ? (
        <>
          <CodeSignIn onSignedIn={finishSignIn} />
          <Button type="button" variant="link" onClick={() => choose()}>
            {m.auth_use_password()}
          </Button>
        </>
      ) : (
        <PasswordSignIn
          redirect={redirect}
          onUseCode={() => choose('code')}
          onSignedIn={finishSignIn}
        />
      )}
    </AuthCard>
  )
}
