import { useState } from 'react'

/**
 * A list's `latest` rows, plus the one passed to `keep` when a refetch finds it removed: its open
 * dialog holds what was typed, and would go with the row. `keep(null)` lets it go.
 */
export function useKeptRow<Row extends { id: string }>(latest: Row[]) {
  const [kept, keep] = useState<Row | null>(null)
  const removed = kept && !latest.some(({ id }) => id === kept.id)
  return { rows: removed ? [...latest, kept] : latest, keep }
}
