import { revalidateLogic } from '@tanstack/react-form'

/**
 * `useForm` options that check the whole form with `check`: not before the first submit, and from
 * then on with every change.
 */
export function checkedBy<Values, Errors>(check: (values: Values) => Errors) {
  return {
    validationLogic: revalidateLogic(),
    validators: { onDynamic: ({ value }: { value: Values }) => check(value) },
  }
}

/**
 * The server schema's `issues` as each form field's first message, which may depend on what the field
 * holds: `fieldAt` names the field that shows an issue at each path. `unplaced` says an issue had no
 * field, for a form-level message.
 */
export function issuesByField<Values extends object, F extends keyof Values & string>(
  issues: readonly { path: readonly PropertyKey[] }[],
  fieldAt: Partial<Record<string, F>>,
  message: { [Field in F]: (value: Values[Field]) => string },
  values: Values,
) {
  const fields: Partial<Record<F, string>> = {}
  let unplaced = false
  for (const issue of issues) {
    const field = fieldAt[issue.path.join('.')]
    if (field) fields[field] ??= message[field](values[field])
    else unplaced = true
  }
  return { fields, unplaced }
}

/** What `checkedBy` needs from the server schema's `result`, for a form where every issue has a field. */
export function fieldErrors<Values extends object, F extends keyof Values & string>(
  { error }: { error?: { issues: readonly { path: readonly PropertyKey[] }[] } | undefined },
  fieldAt: Partial<Record<string, F>>,
  message: { [Field in F]: (value: Values[Field]) => string },
  values: Values,
) {
  return error && { fields: issuesByField(error.issues, fieldAt, message, values).fields }
}

/** The message for a text field that is `missing` while blank, and otherwise `invalid`. */
export function blankOr(missing: () => string, invalid: () => string) {
  return (text: string) => (text.trim() ? invalid() : missing())
}
