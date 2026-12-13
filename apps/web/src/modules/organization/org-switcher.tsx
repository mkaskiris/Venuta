import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** Links to each of the signed-in Person's Orgs, marking the current one. */
export function OrgSwitcher() {
  const orgs = useQuery(orpc.org.list.queryOptions())
  if (!orgs.isSuccess || !orgs.data.length) return null

  return (
    <nav aria-label={m.org_switcher_label()} className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">{m.org_switcher_label()}</h2>
      <ul className="space-y-1">
        {orgs.data.map((org) => (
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
