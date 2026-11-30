import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { defaultCurrencyOf } from '@venuta/core/rules'
import { canManageEvents } from '#/auth/roles'
import { cacheEvent, paymentAccountQuery, useAccountCurrency } from '#/modules/event/event.queries'
import { EventForm, newEventValues } from '#/modules/event/event-form'
import { loadMembership } from '#/modules/organization/org-guard'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** An owner or admin creates a Draft Event. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/new')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug } }) => {
    const org = await loadMembership(context.queryClient, orgSlug, location)
    if (!canManageEvents(org.role)) {
      throw redirect({ to: '/orgs/$orgSlug/events', params: { orgSlug } })
    }
    // Picks the form's starting currency; a failed read starts it at EUR.
    await context.queryClient.prefetchQuery(paymentAccountQuery(orgSlug))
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
          to: '/orgs/$orgSlug/events/$slug',
          params: { orgSlug, slug: created.slug },
        })
      },
    }),
  )

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-bold">{m.events_new_title()}</h1>
        <p className="text-muted-foreground">{m.events_new_description()}</p>
      </header>
      <EventForm
        defaultValues={newEventValues(
          Intl.DateTimeFormat().resolvedOptions().timeZone,
          defaultCurrencyOf(accountCurrency),
        )}
        accountCurrency={accountCurrency}
        submitLabel={m.events_create()}
        pendingLabel={m.events_creating()}
        pending={create.isPending}
        error={create.isError ? m.auth_something_wrong() : null}
        onSave={(event) => create.mutate({ orgSlug, event })}
      />
      <Link to="/orgs/$orgSlug/events" params={{ orgSlug }} className="block text-sm underline">
        {m.events_back()}
      </Link>
    </main>
  )
}
