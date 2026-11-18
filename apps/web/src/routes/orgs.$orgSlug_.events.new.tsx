import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { AuthCard } from '#/components/auth-card'
import { EventForm, newEventValues } from '#/components/event-form'
import { eventQuery, orgEventsQuery } from '#/lib/events'
import { loadMembership } from '#/lib/org-guard'
import { canManageEvents } from '#/lib/org-roles'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** An owner or admin creates a Draft Event. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/new')({
  // Rendered in the browser only: the time zone defaults to the browser's.
  ssr: 'data-only',
  loader: async ({ context, params: { orgSlug } }) => {
    const org = await loadMembership(context.queryClient, orgSlug)
    if (!canManageEvents(org.role)) {
      throw redirect({ to: '/orgs/$orgSlug/events', params: { orgSlug } })
    }
  },
  component: NewEvent,
})

function NewEvent() {
  const { orgSlug } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const create = useMutation(
    orpc.event.create.mutationOptions({
      onSuccess: async (created) => {
        // Cache it before leaving, so the manage page shows it without a refetch.
        queryClient.setQueryData(eventQuery(orgSlug, created.shortCode).queryKey, created)
        void queryClient.invalidateQueries({ queryKey: orgEventsQuery(orgSlug).queryKey })
        await navigate({
          to: '/orgs/$orgSlug/events/$slug',
          params: { orgSlug, slug: created.slug },
        })
      },
    }),
  )

  return (
    <AuthCard
      title={m.events_new_title()}
      description={m.events_new_description()}
      footer={
        <Link to="/orgs/$orgSlug/events" params={{ orgSlug }} className="underline">
          {m.events_back()}
        </Link>
      }
    >
      <EventForm
        defaultValues={newEventValues(Intl.DateTimeFormat().resolvedOptions().timeZone)}
        submitLabel={m.events_create()}
        pendingLabel={m.events_creating()}
        pending={create.isPending}
        error={create.isError ? m.auth_something_wrong() : null}
        onSave={(event) => create.mutate({ orgSlug, event })}
      />
    </AuthCard>
  )
}
