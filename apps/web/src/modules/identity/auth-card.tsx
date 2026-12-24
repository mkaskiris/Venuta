import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { type FormEvent, type ReactNode, useState } from 'react'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { minPasswordLength } from '#/auth/password'
import { TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from '#/components/ui/card'
import { Headline } from '#/components/ui/headline'
import { m } from '#/paraglide/messages'

/** A page with one card for a single task or message, and an optional way elsewhere below it. */
export function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: string
  description?: string
  children?: ReactNode
  footer?: ReactNode
}) {
  return (
    <main className="mx-auto max-w-md px-4 py-8 wrap-anywhere sm:py-14">
      <Card>
        <CardHeader>
          <Headline size="card">{title}</Headline>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        {children ? <CardContent className="grid gap-4">{children}</CardContent> : null}
        {footer ? (
          <CardFooter className="justify-center border-t">
            <p className="text-center text-sm text-muted-foreground [&_a]:text-foreground">
              {footer}
            </p>
          </CardFooter>
        ) : null}
      </Card>
    </main>
  )
}

/** The buttons that end a card, side by side at equal widths. */
export function AuthActions({ children }: { children: ReactNode }) {
  return <div className="grid auto-cols-fr grid-flow-col gap-2.5">{children}</div>
}

/**
 * Submit state shared by the auth forms. `submit` returns an error message or
 * null.
 */
export function useAuthForm(submit: (form: FormData) => Promise<string | null>) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    setError(await submit(new FormData(event.currentTarget)))
    setPending(false)
  }

  return { onSubmit, error, pending }
}

/** `size` is the submit button's: `lg` in an AuthCard, `default` among an Org's settings. */
export function AuthForm({
  form,
  submitLabel,
  pendingLabel,
  size = 'lg',
  children,
}: {
  form: ReturnType<typeof useAuthForm>
  submitLabel: string
  pendingLabel: string
  size?: 'default' | 'lg'
  children: ReactNode
}) {
  return (
    <form method="post" onSubmit={form.onSubmit} className="space-y-4">
      {children}
      {form.error ? (
        <Alert variant="destructive">
          <AlertDescription>{form.error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" size={size} className="w-full" disabled={form.pending}>
        {form.pending ? pendingLabel : submitLabel}
      </Button>
    </form>
  )
}

/** Better Auth's error code when the right password meets an unverified address. */
export function isEmailNotVerified(error: AuthClientError | null) {
  return authErrorCode(error) === 'EMAIL_NOT_VERIFIED'
}

/**
 * Drops everything cached for whoever was signed in, and refetches what's on
 * screen. Invalidating isn't enough: a fetch cancelled with `revert` (an
 * observer unmounting mid-fetch, as StrictMode does in dev) restores the old
 * data, and the router renders its cached matches while it reloads them.
 */
export function useResetSession() {
  const router = useRouter()
  const queryClient = useQueryClient()
  return async () => {
    router.clearCache()
    await queryClient.resetQueries()
  }
}

/**
 * After a successful sign-in: refetch as the signed-in Person and go back to
 * `redirect` (a same-site path), or home.
 */
export function useFinishSignIn(redirect?: string | undefined) {
  const navigate = useNavigate()
  const router = useRouter()
  const resetSession = useResetSession()
  return async () => {
    await resetSession()
    // A full path, which may carry a query string, so not a typed `to`.
    if (redirect) router.history.push(redirect)
    else await navigate({ to: '/' })
  }
}

/** The email and password someone just entered. */
export interface Credentials {
  email: string
  password: string
}

/**
 * Resends the verification email by signing in again with the email and
 * password just entered: Better Auth sends a fresh link when an unverified
 * Person signs in (`sendOnSignIn`) and answers EMAIL_NOT_VERIFIED. If the
 * address was verified in the meantime, the sign-in succeeds and the Person is
 * signed in. Sign-in's rate limit applies.
 */
export function ResendVerification({
  credentials,
  redirect,
}: {
  credentials: Credentials
  redirect?: string | undefined
}) {
  const finishSignIn = useFinishSignIn(redirect)
  const [status, setStatus] = useState<'idle' | 'pending' | 'sent' | 'limited' | 'failed'>('idle')

  async function resend() {
    setStatus('pending')
    // No callbackURL: the server sets the link's, and here it would redirect
    // if the sign-in succeeded.
    const { error } = await authClient.signIn.email(credentials)
    if (!error) return finishSignIn()
    setStatus(isEmailNotVerified(error) ? 'sent' : error.status === 429 ? 'limited' : 'failed')
  }

  const message = {
    sent: m.auth_resend_sent(),
    limited: m.auth_resend_too_many(),
    failed: m.auth_something_wrong(),
  }[status as 'sent' | 'limited' | 'failed']

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="w-full"
        disabled={status === 'pending'}
        onClick={resend}
      >
        {m.auth_resend()}
      </Button>
      {message ? <output className="block text-sm text-muted-foreground">{message}</output> : null}
    </div>
  )
}

export function EmailField({ defaultValue }: { defaultValue?: string }) {
  return (
    <TextField
      name="email"
      label={m.auth_email()}
      size="lg"
      type="email"
      autoComplete="email"
      defaultValue={defaultValue}
      required
    />
  )
}

export function PasswordField({
  isNew = false,
  label = m.auth_password(),
}: {
  isNew?: boolean
  label?: string
}) {
  return (
    <TextField
      name="password"
      label={label}
      size="lg"
      type="password"
      autoComplete={isNew ? 'new-password' : 'current-password'}
      minLength={isNew ? minPasswordLength : undefined}
      required
    />
  )
}
