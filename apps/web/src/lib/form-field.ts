/** What the helpers below read of a TanStack Form field. */
interface FormField {
  name: string
  state: { meta: { errors: readonly unknown[] } }
}

/** The name and first error of a TanStack Form field, for a `Field`. */
export function fieldProps({ name, state }: FormField) {
  const [error] = state.meta.errors
  return { name, error: error ? String(error) : null }
}

/** A TanStack Form field holding text, as the props of a `TextField` or `TextAreaField`. */
export function textFieldProps(
  field: FormField & {
    state: { value: string }
    handleChange: (value: string) => void
    handleBlur: () => void
  },
) {
  return {
    ...fieldProps(field),
    value: field.state.value,
    onBlur: field.handleBlur,
    onChange: (change: { target: { value: string } }) => field.handleChange(change.target.value),
  }
}
