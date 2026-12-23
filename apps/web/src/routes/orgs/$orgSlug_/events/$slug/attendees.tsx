import { createFileRoute } from '@tanstack/react-router'
import { AttendeeList } from '#/modules/event/attendee-list'
import { useEventWorkspace } from '#/modules/event/event-workspace'

/** An Event's attendees: every Member checks them in, owners and admins cancel Registrations. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/attendees')({
  ssr: 'data-only',
  component: Attendees,
})

function Attendees() {
  const { writer, manager } = useEventWorkspace()
  return (
    <AttendeeList
      key={writer.event.id}
      orgSlug={writer.orgSlug}
      event={writer.event}
      canCancel={manager}
    />
  )
}
