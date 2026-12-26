/** `rows` in the order of `ids`; those it doesn't name come last. */
export function inOrderOf<T extends { id: string }>(ids: string[], rows: T[]) {
  const place = ({ id }: T) => (ids.includes(id) ? ids.indexOf(id) : ids.length)
  return [...rows].sort((a, b) => place(a) - place(b))
}
