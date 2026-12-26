/** The text fields of `form` that differ from the `loaded` ones, so a save can send only those. */
export function changedFields<Field extends string>(
  form: { get(field: string): unknown },
  loaded: Record<Field, string | null>,
) {
  const changed: { [F in Field]?: string } = {}
  for (const field in loaded) {
    const typed = form.get(field)
    if (typeof typed === 'string' && typed !== (loaded[field] ?? '')) changed[field] = typed
  }
  return changed
}
