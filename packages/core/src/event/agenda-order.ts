// Kept free of Temporal: every page's bundle reaches this file through the query cache.

export type SessionTimes = { day: number; startsAt: string; endsAt: string }

/** Whether a Session finishes on the day after its own: its end is earlier than its start. */
export function endsNextDay({ startsAt, endsAt }: Omit<SessionTimes, 'day'>) {
  return endsAt < startsAt
}

type Listed = SessionTimes & { id: string; title: string }

/** The order an agenda lists its Sessions in: by day, then start, then title. */
export function byAgendaOrder(a: Listed, b: Listed) {
  return (
    a.day - b.day ||
    // `HH:mm` sorts as text. Ids only settle a tie.
    compareText(a.startsAt, b.startsAt) ||
    a.title.localeCompare(b.title, 'en') ||
    compareText(a.id, b.id)
  )
}

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}
