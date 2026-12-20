import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { Popover } from 'radix-ui'
import type { ReactNode } from 'react'
import { authClient } from '#/auth/auth-client'
import { canInvite } from '#/auth/roles'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { roleLabel } from '#/modules/organization/invitation.queries'
import { OrgSwitcher } from '#/modules/organization/org-switcher'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export function AppHeader() {
  const orgSlug = useParams({ strict: false, select: (params) => params.orgSlug })
  return (
    <header className="border-b border-secondary-foreground/15 bg-black text-secondary-foreground">
      <div className="mx-auto grid max-w-7xl grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 px-4 sm:px-8 md:grid-cols-[1fr_auto_1fr]">
        <Link
          to="/"
          className="flex h-17 items-center justify-self-start gap-1.5 font-display text-[25px] tracking-[0.01em] uppercase no-underline focus-visible:outline-gold"
        >
          <img src="/venuta.svg" alt="" className="size-10" />
          Venuta
        </Link>
        {orgSlug ? <OrgNavigation orgSlug={orgSlug} /> : <PublicAccount />}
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
      <Popover.Trigger className="col-start-2 row-start-1 flex min-h-11 min-w-0 max-w-full items-center justify-self-end gap-2 text-left text-sm font-semibold hover:text-gold focus-visible:outline-gold md:col-start-3">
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
        <Link to="/your-events" preload={false} className="font-semibold">
          {m.home_your_events_title()}
        </Link>
        {children}
      </Popover.Content>
    </Popover.Root>
  )
}

function PublicAccount() {
  const me = useQuery(orpc.me.queryOptions({ retry: false }))
  if (!me.isSuccess) {
    return (
      <div className="justify-self-end md:col-start-3">
        <Button asChild variant="outline">
          <Link to="/sign-in">{m.auth_sign_in()}</Link>
        </Button>
      </div>
    )
  }
  const words = me.data.name.split(/\s+/)
  const initials = words
    .filter((_, index) => index === 0 || index === words.length - 1)
    .map((word) => [...word][0])
    .join('')
    .toUpperCase()
  return (
    <HeaderMenu
      label={me.data.name}
      trigger={
        <>
          <span aria-hidden className="shrink-0 text-gold">
            {initials}
          </span>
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

function OrgNavigation({ orgSlug }: { orgSlug: string }) {
  // Every Org loader checks membership. Only show navigation for a successful check.
  const membership = useQuery({
    ...orpc.org.get.queryOptions({ input: { orgSlug } }),
    enabled: false,
  })
  if (!membership.isSuccess) return null
  const org = membership.data
  const linkStyle =
    'flex min-h-11 items-center no-underline hover:text-gold focus-visible:outline-gold md:min-h-17 aria-[current=page]:font-semibold aria-[current=page]:text-gold aria-[current=page]:shadow-[inset_0_-3px_var(--gold)]'
  return (
    <>
      <nav className="col-span-full row-start-2 flex justify-between text-sm text-secondary-foreground/75 md:col-span-1 md:col-start-2 md:row-start-1 md:gap-7">
        <Link
          className={linkStyle}
          to="/orgs/$orgSlug"
          params={{ orgSlug }}
          activeOptions={{ exact: true }}
        >
          {m.org_overview_link()}
        </Link>
        <Link className={linkStyle} to="/orgs/$orgSlug/events" params={{ orgSlug }}>
          {m.org_events_link()}
        </Link>
        {canInvite(org.role) ? (
          <Link className={linkStyle} to="/orgs/$orgSlug/members" params={{ orgSlug }}>
            {m.org_members_link()}
          </Link>
        ) : null}
        <Link className={linkStyle} to="/orgs/$orgSlug/settings" params={{ orgSlug }}>
          {m.org_settings_link()}
        </Link>
      </nav>
      <HeaderMenu
        label={m.org_switcher_label()}
        trigger={
          <span className="min-w-0">
            <span className="block truncate">{org.name}</span>
            <span className="block text-xs font-normal text-secondary-foreground/75 capitalize">
              {roleLabel(org.role)}
            </span>
          </span>
        }
      >
        <OrgSwitcher />
        <Button asChild variant="outline">
          <Link to="/new">{m.org_new_link()}</Link>
        </Button>
      </HeaderMenu>
    </>
  )
}
