import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { type ComponentProps, type ReactNode, type SubmitEvent, useState } from 'react'
import { minPasswordLength } from '#/auth/password'
import { EmailField } from '#/components/email-field'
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

/** A card's buttons, side by side at equal widths. */
export function AuthActions({ children }: { children: ReactNode }) {
  return <div className="grid auto-cols-fr grid-flow-col gap-2.5">{children}</div>
}

/**
 * Submit state shared by the auth forms. `submit` returns an error message or
 * null.
 */
export function useAuthForm(
  submit: (data: FormData, form: HTMLFormElement) => Promise<string | null>,
) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setPending(true)
    setError(null)
    setError(await submit(new FormData(form, event.nativeEvent.submitter), form))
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
  otherAction,
  children,
}: {
  form: ReturnType<typeof useAuthForm>
  submitLabel: string
  pendingLabel: string
  size?: 'default' | 'lg'
  otherAction?: ReactNode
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
      <Button type="submit" size={size} className="w-full" pending={form.pending}>
        {form.pending ? pendingLabel : submitLabel}
      </Button>
      {otherAction}
    </form>
  )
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

/** `autoComplete` is `username` where a password follows, so a password manager pairs the two. */
export function AuthEmailField({
  autoComplete = 'email',
  ...input
}: Pick<
  ComponentProps<typeof EmailField>,
  'autoComplete' | 'defaultValue' | 'onChange' | 'readOnly'
>) {
  return (
    <EmailField
      name="email"
      label={m.auth_email()}
      size="lg"
      autoComplete={autoComplete}
      required
      {...input}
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
