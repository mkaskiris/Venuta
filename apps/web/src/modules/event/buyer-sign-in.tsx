import { useLocation } from '@tanstack/react-router'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { AuthActions, useResetSession } from '#/modules/identity/auth-card'
import { ConfirmCode, RequestCode } from '#/modules/identity/code-sign-in'
import { accountToFinish, NameAndPassword } from '#/modules/identity/name-and-password'
import { PasswordSignIn } from '#/modules/identity/password-sign-in'
import { m } from '#/paraglide/messages'

/** The screens before a code is sent. `code` is the one for signing in without the password. */
type Screen = 'choice' | 'guest' | 'signUp' | 'password' | 'code'

const start: { screen: Screen; codeSent: boolean } = { screen: 'choice', codeSent: false }

/**
 * How a signed-out Buyer continues: as a guest, signing in or signing up, and the screen each is
 * at. Call it where it never unmounts, so going back keeps the email typed.
 */
export function useBuyerSignIn() {
  const [at, setAt] = useState(start)
  const [email, setEmail] = useState('')
  // From the code being accepted, when the Buyer is already signed in, until their name is saved.
  const [signingUp, setSigningUp] = useState<'started' | { name: string; email: string } | null>(
    null,
  )
  const finishing = signingUp === 'started' ? null : signingUp
  const screen = finishing ? 'finish' : at.codeSent ? 'confirm' : at.screen

  return {
    screen,
    title: {
      choice: m.registration_how_to_continue(),
      guest: m.registration_guest_title(),
      signUp: m.auth_sign_up_title(),
      password: m.auth_sign_in_title(),
      code: m.auth_sign_in_title(),
      confirm: m.auth_check_email_title(),
      finish: m.auth_finish_title(),
    }[screen],
    email,
    setEmail,
    isSignUp: at.screen === 'signUp',
    finishing,
    signingUp: signingUp !== null,
    setSigningUp,
    open: (next: Screen) => setAt({ screen: next, codeSent: false }),
    /** A code can arrive after the Buyer went back, which must not pull them forward again. */
    codeSent(address: string) {
      setEmail(address)
      setAt((now) => (now.screen === at.screen ? { ...now, codeSent: true } : now))
    },
    /** Goes back one screen. False when there is none, so the Buyer goes back to the tickets. */
    back() {
      if (screen === 'choice' || screen === 'finish') return false
      if (at.codeSent) setAt({ ...at, codeSent: false })
      else setAt({ ...start, screen: at.screen === 'code' ? 'password' : 'choice' })
      return true
    },
    done() {
      setAt(start)
      setSigningUp(null)
    },
  }
}

/** Calls `onDone` once the Buyer is signed in and has finished signing up. */
export function BuyerSignIn({
  signIn,
  onDone,
}: {
  signIn: ReturnType<typeof useBuyerSignIn>
  onDone: () => void
}) {
  const resetSession = useResetSession()
  const page = useLocation({ select: ({ href }) => href })

  async function finish() {
    await resetSession()
    signIn.done()
    onDone()
  }

  async function finishSigningUp() {
    signIn.setSigningUp('started')
    const account = await accountToFinish(signIn.email)
    if (!account) return finish()
    await resetSession()
    signIn.setSigningUp(account)
  }

  function content() {
    switch (signIn.screen) {
      case 'choice':
        return <Choice onChoose={signIn.open} />
      case 'password':
        return (
          <PasswordSignIn
            email={signIn.email}
            redirect={page}
            onType={signIn.setEmail}
            onUseCode={() => signIn.open('code')}
            onSignedIn={finish}
          />
        )
      case 'confirm':
        return (
          <ConfirmCode
            email={signIn.email}
            confirmLabel={m.auth_continue()}
            onBack={signIn.back}
            onSignedIn={signIn.isSignUp ? finishSigningUp : finish}
          />
        )
      case 'finish':
        return signIn.finishing ? (
          <>
            <p className="text-sm text-muted-foreground">{m.auth_finish_description()}</p>
            <NameAndPassword account={signIn.finishing} onDone={finish} />
          </>
        ) : null
      default:
        return (
          <>
            <RequestCode
              // Each way starts without the other's error.
              key={signIn.screen}
              email={signIn.email}
              onType={signIn.setEmail}
              onSent={signIn.codeSent}
            />
            {signIn.screen === 'guest' ? (
              <p className="text-center text-sm text-muted-foreground">
                {m.registration_guest_hint()}
              </p>
            ) : null}
          </>
        )
    }
  }

  return <div className="grid gap-4 px-6 pt-1 pb-6">{content()}</div>
}

function Choice({ onChoose }: { onChoose: (screen: 'guest' | 'password' | 'signUp') => void }) {
  return (
    <>
      <div className="grid gap-2">
        <Button size="lg" onClick={() => onChoose('guest')}>
          {m.registration_as_guest()}
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          {m.registration_as_guest_hint()}
        </p>
      </div>
      <p className="flex items-center gap-3 text-sm text-muted-foreground before:flex-1 before:border-t before:border-border after:flex-1 after:border-t after:border-border">
        {m.registration_or_account()}
      </p>
      <AuthActions>
        <Button size="lg" variant="outline" onClick={() => onChoose('password')}>
          {m.auth_sign_in()}
        </Button>
        <Button size="lg" variant="outline" onClick={() => onChoose('signUp')}>
          {m.auth_sign_up()}
        </Button>
      </AuthActions>
      <p className="text-center text-sm text-muted-foreground">{m.registration_tickets_kept()}</p>
    </>
  )
}
