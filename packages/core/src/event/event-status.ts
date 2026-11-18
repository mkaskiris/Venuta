import { fail, ok, type Result } from '@venuta/db'
import type { EventDetails } from '@venuta/db/event/event.repository'

export type EventStatus = EventDetails['status']

/** Each status an owner or admin can move an Event to, and the one status it moves from. */
const moves = { published: 'draft', draft: 'published' } as const satisfies Record<
  string,
  EventStatus
>

export type StatusTarget = keyof typeof moves

/** Whether an Event in `from` can move to `to`: Draft to Published and back, nothing else. */
export function statusMove(
  from: EventStatus,
  to: StatusTarget,
): Result<void, 'EVENT_STATUS_CONFLICT'> {
  return from === moves[to] ? ok(undefined) : fail('EVENT_STATUS_CONFLICT')
}
