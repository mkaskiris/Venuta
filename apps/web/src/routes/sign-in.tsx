import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { redirectSearch } from '#/lib/redirect'
import { AuthCard, useFinishSignIn } from '#/modules/identity/auth-card'
import { CodeSignIn } from '#/modules/identity/code-sign-in'
import { PasswordSignIn } from '#/modules/identity/password-sign-in'
import { m } from '#/paraglide/messages'

/** `redirect`: the same-site path to go back to once signed in, such as an Event's page. */
export const Route = createFileRoute('/sign-in')({
  ssr: 'data-only',
  validateSearch: redirectSearch,
  component: SignIn,
})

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
        <PasswordSignIn
          redirect={search.redirect}
          onUseCode={() => setByCode(true)}
          onSignedIn={finishSignIn}
        />
      )}
    </AuthCard>
  )
}
