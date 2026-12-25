import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { redirectSearch } from '#/lib/redirect'
import { AuthCard, useFinishSignIn, useResetSession } from '#/modules/identity/auth-card'
import { CodeSignIn } from '#/modules/identity/code-sign-in'
import { accountToFinish, NameAndPassword } from '#/modules/identity/name-and-password'
import { m } from '#/paraglide/messages'

/** `redirect`: the same-site path to go back to once verified and signed in. */
export const Route = createFileRoute('/sign-up')({
  ssr: 'data-only',
  validateSearch: redirectSearch,
  component: SignUp,
})

function SignUp() {
  const search = Route.useSearch()
  const finishSignIn = useFinishSignIn(search.redirect)
  const resetSession = useResetSession()
  const [account, setAccount] = useState<Awaited<ReturnType<typeof accountToFinish>>>(null)

  if (account) {
    return (
      <AuthCard title={m.auth_finish_title()} description={m.auth_finish_description()}>
        <NameAndPassword account={account} onDone={finishSignIn} />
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
        onSignedIn={async (email) => {
          const unfinished = await accountToFinish(email)
          if (!unfinished) return finishSignIn()
          await resetSession()
          setAccount(unfinished)
        }}
      />
    </AuthCard>
  )
}
