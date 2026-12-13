import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams } from '@tanstack/react-router'
import { ChevronDown, UserRound } from 'lucide-react'
import { Popover } from 'radix-ui'
import type { ReactNode } from 'react'
import { authClient } from '#/auth/auth-client'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { OrgSwitcher } from '#/modules/organization/org-switcher'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export function AppHeader() {
  const orgSlug = useParams({ strict: false, select: (params) => params.orgSlug })
  return (
    <header className="border-b border-secondary-foreground/15 bg-black text-secondary-foreground">
      <div className="mx-auto flex min-h-17 max-w-7xl items-center justify-between gap-x-4 px-4 sm:px-8">
        <Link
          to="/"
          className="flex shrink-0 items-center gap-1.5 font-display text-[25px] tracking-[0.01em] uppercase no-underline focus-visible:outline-gold"
        >
          <img src="/venuta.svg" alt="" className="size-10" />
          Venuta
        </Link>
        {orgSlug ? null : <PublicAccount />}
      </div>
    </header>
  )
}

function HeaderMenu({
  label,
  trigger,
  children,
}: {
  label: string
  trigger: ReactNode
  children: ReactNode
}) {
  const path = useLocation({ select: (location) => location.pathname })
  return (
    <Popover.Root key={path}>
      <Popover.Trigger className="flex min-h-11 min-w-0 items-center gap-2 text-left text-sm font-semibold hover:text-gold focus-visible:outline-gold">
        {trigger}
        <ChevronDown aria-hidden className="size-4 shrink-0 text-gold" />
      </Popover.Trigger>
      <Popover.Content
        aria-label={label}
        align="end"
        sideOffset={10}
        collisionPadding={16}
        className="z-50 grid max-h-(--radix-popover-content-available-height) w-72 max-w-(--radix-popover-content-available-width) gap-4 overflow-y-auto rounded-md border bg-popover p-4 text-sm text-foreground shadow-lg"
      >
        {children}
      </Popover.Content>
    </Popover.Root>
  )
}

function PublicAccount() {
  const me = useQuery(orpc.me.queryOptions({ retry: false }))
  if (!me.isSuccess) {
    return (
      <Button asChild variant="outline">
        <Link to="/sign-in">{m.auth_sign_in()}</Link>
      </Button>
    )
  }
  return (
    <HeaderMenu
      label={me.data.name}
      trigger={
        <>
          <UserRound aria-hidden className="size-5 shrink-0 text-gold" />
          <span className="truncate">{me.data.name}</span>
        </>
      }
    >
      <Link to="/profile" className="font-semibold">
        {m.profile_link()}
      </Link>
      <OrgSwitcher />
      <SignOut />
    </HeaderMenu>
  )
}

function SignOut() {
  const signOut = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.signOut()
      if (error) throw error
      // Leave even a protected page with a fresh router and query cache.
      window.location.replace('/')
    },
  })
  return (
    <>
      {signOut.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      <Button variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        {m.auth_sign_out()}
      </Button>
    </>
  )
}
