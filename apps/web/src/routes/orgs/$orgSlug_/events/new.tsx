import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { defaultCurrencyOf, newEventTicketType } from '@venuta/core/rules'
import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { canManageEvents } from '#/auth/roles'
import { OrganizerPage, PageHeader } from '#/components/page-section'
import { Button } from '#/components/ui/button'
import { BackToEvents } from '#/modules/event/back-to-events'
import { cacheEvent } from '#/modules/event/event.queries'
import { EventForm, newEventValues, useEventForm } from '#/modules/event/event-form'
import { BesideLiveTicket } from '#/modules/event/live-ticket'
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
  const { data: org } = useSuspenseQuery(orpc.org.get.queryOptions({ input: { orgSlug } }))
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
  // Once, because the form follows its default values and these move with the clock.
  const [defaultValues] = useState(() =>
    newEventValues(Intl.DateTimeFormat().resolvedOptions().timeZone),
  )
  const draft = useEventForm({
    defaultValues,
    defaultCurrency: defaultCurrencyOf(accountCurrency),
    onSave: (event) => create.mutate({ orgSlug, event }),
  })

  return (
    <OrganizerPage>
      <div>
        <BackToEvents orgSlug={orgSlug} />
        <PageHeader title={m.events_new_title()} description={m.events_new_description()} />
      </div>
      <BesideLiveTicket draft={draft} orgName={org.name} ticketType={newEventTicketType}>
        <EventForm
          draft={draft}
          accountCurrency={accountCurrency}
          submitLabel={
            <>
              {m.events_create()}
              <ArrowRight aria-hidden />
            </>
          }
          pendingLabel={m.events_creating()}
          pending={create.isPending}
          error={create.isError ? m.auth_something_wrong() : null}
          beside={
            <Button asChild variant="ghost" pending={create.isPending}>
              <Link to="/orgs/$orgSlug/events" params={{ orgSlug }}>
                {m.events_new_cancel()}
              </Link>
            </Button>
          }
        />
      </BesideLiveTicket>
    </OrganizerPage>
  )
}
