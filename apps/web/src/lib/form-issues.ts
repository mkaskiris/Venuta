/**
 * The server schema's `issues` as each form field's first message: `fieldAt`
 * names the field that shows an issue at each path. `unplaced` says an issue
 * had no field, for a form-level message.
 */
export function issuesByField<F extends string>(
  issues: readonly { path: readonly PropertyKey[] }[],
  fieldAt: Partial<Record<string, F>>,
  message: Record<F, () => string>,
) {
  const fields: Partial<Record<F, string>> = {}
  let unplaced = false
  for (const issue of issues) {
    const field = fieldAt[issue.path.join('.')]
    if (field) fields[field] ??= message[field]()
    else unplaced = true
  }
  return { fields, unplaced }
}
