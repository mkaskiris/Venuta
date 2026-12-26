/** Whether `ids` is an order of `existing`: each of them once, and nothing else. */
export function namesEachOnce(ids: string[], existing: Set<string>) {
  const sent = new Set(ids)
  return (
    ids.length === sent.size && sent.size === existing.size && ids.every((id) => existing.has(id))
  )
}
