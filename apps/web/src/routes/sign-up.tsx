import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { redirectSearch } from '#/lib/redirect'
import { AuthCard, useFinishSignIn, useResetSession } from '#/modules/identity/auth-card'
import { CodeSignIn } from '#/modules/identity/code-sign-in'
import { NameAndPassword, nameToFinishWith } from '#/modules/identity/name-and-password'
import { m } from '#/paraglide/messages'

/** `redirect`: the same-site path to go back to once signed up. */
export const Route = createFileRoute('/sign-up')({
  ssr: 'data-only',
  validateSearch: redirectSearch,
  component: SignUp,
})

function SignUp() {
  const search = Route.useSearch()
  const finishSignIn = useFinishSignIn(search.redirect)
  const resetSession = useResetSession()
  // Set once the code is right and there is no password yet.
  const [name, setName] = useState<string | null>(null)

  if (name !== null) {
    return (
      <AuthCard title={m.auth_finish_title()} description={m.auth_finish_description()}>
        <NameAndPassword name={name} onDone={finishSignIn} />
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
          <Link to="/sign-in" search={search}>
            {m.auth_sign_in()}
          </Link>
        </span>
      }
    >
      <CodeSignIn
        confirmLabel={m.auth_continue()}
        onSignedIn={async () => {
          const startWith = await nameToFinishWith()
          if (startWith === null) return finishSignIn()
          // They are signed in from here on, even if they leave the last step.
          await resetSession()
          setName(startWith)
        }}
      />
    </AuthCard>
  )
}
