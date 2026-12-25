import type { ComponentProps, ReactNode } from 'react'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Textarea } from '#/components/ui/textarea'

interface FieldProps {
  /** Also the control's id. */
  name: string
  label: string
  hint?: ReactNode
  error?: string | null | undefined
}

/** The props a control needs to belong to its label, hint and error. */
type ControlProps = Pick<
  ComponentProps<'input'>,
  'id' | 'name' | 'aria-invalid' | 'aria-describedby'
>

/** A label, the control `children` renders, and an optional hint and error. */
export function Field({
  name,
  label,
  hint,
  error,
  children,
}: FieldProps & { children: (control: ControlProps) => ReactNode }) {
  const hintId = `${name}-hint`
  const errorId = `${name}-error`
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      {children({
        id: name,
        name,
        'aria-invalid': error ? true : undefined,
        'aria-describedby':
          [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined,
      })}
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function TextField({
  name,
  label,
  hint,
  error,
  ...input
}: FieldProps & Omit<ComponentProps<typeof Input>, 'id' | 'name'>) {
  return (
    <Field name={name} label={label} hint={hint} error={error}>
      {(control) => <Input {...control} {...input} />}
    </Field>
  )
}

export function TextAreaField({
  name,
  label,
  hint,
  error,
  ...textarea
}: FieldProps & Omit<ComponentProps<typeof Textarea>, 'id' | 'name'>) {
  return (
    <Field name={name} label={label} hint={hint} error={error}>
      {(control) => <Textarea {...control} {...textarea} />}
    </Field>
  )
}
