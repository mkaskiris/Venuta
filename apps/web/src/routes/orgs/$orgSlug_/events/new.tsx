import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { defaultCurrencyOf } from '@venuta/core/rules'
import { canManageEvents } from '#/auth/roles'
import { OrganizerPage } from '#/components/page-section'
import { Headline } from '#/components/ui/headline'
import { cacheEvent } from '#/modules/event/event.queries'
import { EventForm, newEventValues, useEventForm } from '#/modules/event/event-form'
import { loadMembership } from '#/modules/organization/org-guard'
import { useAccountCurrency } from '#/modules/organization/payment-account.queries'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** An owner or admin enters a new Event's details, which creates the Draft, then goes on to its Media. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/new')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug } }) => {
    const org = await loadMembership(context.queryClient, orgSlug, location)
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
  const accountCurrency = useAccountCurrency(orgSlug)
  const create = useMutation(
    orpc.event.create.mutationOptions({
      onSuccess: async (created) => {
        cacheEvent(queryClient, orgSlug, created)
        await navigate({
          to: '/orgs/$orgSlug/events/$slug/media',
          params: { orgSlug, slug: created.slug },
          // Going back to the filled-in form would create the Event again.
          replace: true,
        })
      },
    }),
  )
  const draft = useEventForm({
    defaultValues: newEventValues(Intl.DateTimeFormat().resolvedOptions().timeZone),
    defaultCurrency: defaultCurrencyOf(accountCurrency),
    onSave: (event) => create.mutate({ orgSlug, event }),
  })

  return (
    <OrganizerPage>
      <header className="space-y-1">
        <Headline size="compact">{m.events_new_title()}</Headline>
        <p className="text-sm text-muted-foreground">{m.events_new_description()}</p>
      </header>
      <div className="max-w-3xl">
        <EventForm
          draft={draft}
          accountCurrency={accountCurrency}
          submitLabel={m.events_create()}
          pendingLabel={m.events_creating()}
          pending={create.isPending}
          error={create.isError ? m.auth_something_wrong() : null}
        />
      </div>
      <Link to="/orgs/$orgSlug/events" params={{ orgSlug }} className="block text-sm underline">
        {m.events_back()}
      </Link>
    </OrganizerPage>
  )
}
