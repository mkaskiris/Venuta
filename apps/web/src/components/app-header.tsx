import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { Popover } from 'radix-ui'
import type { ReactNode } from 'react'
import { authClient } from '#/auth/auth-client'
import { canInvite } from '#/auth/roles'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { signInSearch } from '#/lib/redirect'
import { PersonAvatar } from '#/modules/identity/person-avatar'
import { roleLabel } from '#/modules/organization/invitation.queries'
import { OrgLogo } from '#/modules/organization/org-logo'
import { OrgSwitcher } from '#/modules/organization/org-switcher'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export function AppHeader() {
  const orgSlug = useParams({ strict: false, select: (params) => params.orgSlug })
  return (
    <header>
      <div className="mx-auto grid max-w-7xl grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 px-4 sm:px-8 md:grid-cols-[1fr_auto_1fr]">
        <Link
          to="/"
          className="flex h-17 items-center justify-self-start gap-2.5 text-xl font-extrabold tracking-[-0.03em] lowercase no-underline"
        >
          <img src="/venuta.svg" alt="" className="size-6" />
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
      <Popover.Trigger className="col-start-2 row-start-1 flex min-h-11 min-w-0 max-w-full items-center justify-self-end gap-2 rounded-full border px-3.5 py-1 text-left text-sm font-semibold hover:bg-accent hover:text-accent-foreground has-data-[slot=avatar]:pl-1.5 has-data-[slot=org-logo]:pl-2 md:col-start-3">
        {trigger}
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      </Popover.Trigger>
      <Popover.Content
        aria-label={label}
        align="end"
        sideOffset={10}
        collisionPadding={16}
        className="z-50 grid max-h-(--radix-popover-content-available-height) w-72 max-w-(--radix-popover-content-available-width) gap-4 overflow-y-auto rounded-lg border bg-popover p-4 text-sm text-foreground shadow-lg"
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
  const location = useLocation()
  if (!me.isSuccess) {
    return (
      <div className="justify-self-end md:col-start-3">
        <Button asChild variant="outline">
          <Link to="/sign-in" search={signInSearch(location)}>
            {m.auth_sign_in()}
          </Link>
        </Button>
      </div>
    )
  }
  return (
    <HeaderMenu
      label={me.data.name}
      trigger={
        <>
          <PersonAvatar person={me.data} size="sm" />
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
    'flex min-h-11 items-center no-underline hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:shadow-[inset_0_-2px_var(--primary)]'
  return (
    <>
      <nav className="col-span-full row-start-2 flex justify-between text-sm text-muted-foreground md:col-span-1 md:col-start-2 md:row-start-1 md:gap-7">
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
          <>
            <OrgLogo org={org} size="sm" />
            <span className="min-w-0">
              <span className="block truncate">{org.name}</span>
              <span className="block text-xs font-normal text-muted-foreground capitalize">
                {roleLabel(org.role)}
              </span>
            </span>
          </>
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
