/** The text fields of `form` that differ from the `loaded` ones, so a save can send only those. */
export function changedFields<Field extends string>(
  form: FormData,
  loaded: Record<Field, string | null>,
) {
  const changed: { [F in Field]?: string } = {}
  for (const field in loaded) {
    const typed = form.get(field)
    // A field the form doesn't show is null.
    if (typeof typed === 'string' && typed !== (loaded[field] ?? '')) changed[field] = typed
  }
  return changed
}
