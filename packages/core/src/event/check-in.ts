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
