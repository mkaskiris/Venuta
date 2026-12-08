import type { Attendee } from '@venuta/core'
import { m } from '#/paraglide/messages'

type Status = Attendee['status']

/** How the attendee list names a Registration's status. */
export function attendeeStatusLabel(status: Status): string {
  switch (status) {
    case 'pending':
      return m.attendees_status_pending()
    case 'active':
      return m.attendees_status_active()
    case 'cancelled':
      return m.attendees_status_cancelled()
    default:
      return status satisfies never
  }
}

/** Whether an organizer may cancel a Registration with `status`: only an active one. */
export function canCancelAttendee(status: Status): boolean {
  switch (status) {
    case 'active':
      return true
    case 'pending':
    case 'cancelled':
      return false
    default:
      return status satisfies never
  }
}
