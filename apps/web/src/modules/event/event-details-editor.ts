import { isDefinedError } from '@orpc/client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { orpc } from '#/orpc/client'
import { cacheEvent, type Event, eventQuery } from './event.queries'
import { eventValues, useEventForm } from './event-form'
import type { EventWriter } from './event-writer'

/**
 * The Details section's draft and its save. The workspace holds them, so moving to another section
 * loses neither what was typed nor a refusal that arrives meanwhile.
 */
export function useEventDetailsEditor({ orgSlug, event, version, onWritten }: EventWriter) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const update = useMutation(
    orpc.event.update.mutationOptions({
      onSuccess: async (updated) => {
        onWritten(updated.version)
        cacheEvent(queryClient, orgSlug, updated)
        // A new title is a new slug. The person may be in another section by now, or have left.
        await navigate({
          to: '.',
          params: (current) =>
            current.slug === event.slug ? { ...current, slug: updated.slug } : current,
          search: true,
          replace: true,
        })
      },
      onError: (error) => {
        // Refused for good, so the refetched Event swaps the form for the read-only view
        // or locks its currency.
        if (
          isDefinedError(error) &&
          (error.code === 'EVENT_CANCELLED' ||
            error.code === 'EVENT_ENDED' ||
            error.code === 'CURRENCY_LOCKED')
        ) {
          void queryClient.invalidateQueries({
            queryKey: eventQuery(orgSlug, event.shortCode).queryKey,
          })
        }
      },
    }),
  )
  const draft = useEventForm({
    defaultValues: eventValues(event),
    onSave: (input) => update.mutate({ orgSlug, code: event.shortCode, version, event: input }),
  })
  return {
    draft,
    update,
    /** Drops the draft and any refusal, and starts again from `latest`. */
    reset: (latest: Event) => {
      draft.form.reset(eventValues(latest))
      update.reset()
    },
  }
}
