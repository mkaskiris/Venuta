import type { EventStatus } from './event-status.ts'

/**
 * Whether the Event admits Check-ins at `now`: Published, in person, and strictly before
 * it ends, from before it starts. Undoing one needs none of this.
 */
export function admitsCheckIns(
  event: { status: EventStatus; endsAt: Date; inPerson: boolean },
  now: Date,
): boolean {
  return event.status === 'published' && event.inPerson && now < event.endsAt
}

/** Narrows the attendee list to active seats checked in, or to those still expected. */
export const attendanceFilters = ['checked_in', 'not_checked_in'] as const

export type AttendanceFilter = (typeof attendanceFilters)[number]
