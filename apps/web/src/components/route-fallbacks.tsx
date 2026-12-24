import { Link, useRouter } from '@tanstack/react-router'
import type { ReactElement } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { AuthActions, AuthCard } from '#/modules/identity/auth-card'
import { m } from '#/paraglide/messages'

/** The router's default error screen: a page failed to load or render. */
export function AppError(): ReactElement {
  const router = useRouter()

  return (
    <AuthCard title={m.app_error_title()}>
      <Alert variant="destructive">
        <AlertDescription>{m.app_error_description()}</AlertDescription>
      </Alert>
      <AuthActions>
        {/* Re-runs the loaders and resets the error boundary. */}
        <Button size="lg" onClick={() => router.invalidate()}>
          {m.app_error_try_again()}
        </Button>
        <Button asChild variant="outline" size="lg">
          <Link to="/">{m.app_home()}</Link>
        </Button>
      </AuthActions>
    </AuthCard>
  )
}

/** The router's default not-found screen: no route matches the URL. */
export function AppNotFound(): ReactElement {
  return (
    <AuthCard title={m.app_not_found_title()} description={m.app_not_found_description()}>
      <Button asChild size="lg">
        <Link to="/">{m.app_home()}</Link>
      </Button>
    </AuthCard>
  )
}
