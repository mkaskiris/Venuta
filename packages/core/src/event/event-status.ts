export type EventStatus = 'draft' | 'published' | 'cancelled'

/** The statuses an owner or admin can move an Event to. */
export const statusTargets = [
  'draft',
  'published',
  'cancelled',
] as const satisfies readonly EventStatus[]

export type StatusTarget = (typeof statusTargets)[number]

/** Each status an owner or admin can move an Event to, and the one status it moves from. */
const moves = {
  published: 'draft',
  draft: 'published',
  cancelled: 'published',
} as const satisfies Record<StatusTarget, EventStatus>

/** The one status an Event moves to `to` from. */
export function statusBefore(to: StatusTarget): EventStatus {
  return moves[to]
}

/** The statuses an owner or admin can move an Event in `from` to; none from Cancelled, which is final. */
export function nextStatuses(from: EventStatus): StatusTarget[] {
  return statusTargets.filter((to) => moves[to] === from)
}
