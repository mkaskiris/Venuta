import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** The header menu's list of the signed-in Person's Orgs. */
export function OrgSwitcher() {
  const orgs = useQuery(orpc.org.list.queryOptions())
  if (!orgs.isSuccess || !orgs.data.length) return null

  return (
    <div className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">{m.org_switcher_label()}</h2>
      <OrgLinks orgs={orgs.data} />
    </div>
  )
}

/** Links to each Org, marking the current one. */
export function OrgLinks({ orgs }: { orgs: { slug: string; name: string }[] }) {
  return (
    <nav aria-label={m.org_switcher_label()}>
      <ul className="space-y-1">
        {orgs.map((org) => (
          <li key={org.slug}>
            <Link
              to="/orgs/$orgSlug"
              params={{ orgSlug: org.slug }}
              className="block wrap-anywhere rounded-md p-2 no-underline hover:bg-accent hover:text-accent-foreground"
              activeProps={{ className: 'bg-accent font-semibold text-accent-foreground' }}
            >
              {org.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
