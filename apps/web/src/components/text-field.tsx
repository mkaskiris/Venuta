import type { ComponentProps, ReactNode } from 'react'
import { CharacterCount } from '#/components/character-count'
import { Input } from '#/components/ui/input'
import { Label, RequiredMark } from '#/components/ui/label'
import { Textarea } from '#/components/ui/textarea'

interface FieldProps {
  /** Also the control's id. */
  name: string
  label: string
  hint?: ReactNode
  error?: string | null | undefined
  required?: boolean | undefined
}

/** The props a control needs to belong to its label, hint and error. */
type ControlProps = Pick<
  ComponentProps<'input'>,
  'id' | 'name' | 'required' | 'aria-invalid' | 'aria-describedby'
>

/** A label, the control `children` renders, and an optional hint and error. */
export function Field({
  name,
  label,
  hint,
  error,
  required,
  count,
  children,
}: FieldProps & {
  /** Shown at the right of the label. */
  count?: ReactNode
  children: (control: ControlProps) => ReactNode
}) {
  const hintId = `${name}-hint`
  const errorId = `${name}-error`
  return (
    <div className="group/counted min-w-0 space-y-1.5">
      <div className="relative flex items-baseline justify-between gap-3">
        <Label htmlFor={name}>
          <span className="min-w-0">
            {label}
            {required ? <RequiredMark /> : null}
          </span>
        </Label>
        {count}
      </div>
      {children({
        id: name,
        name,
        required,
        'aria-invalid': error ? true : undefined,
        'aria-describedby':
          [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined,
      })}
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </div>
  )
}

/** The error under a control, which names it in `aria-describedby`. */
export function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p
      id={id}
      data-slot="field-error"
      className="animate-in text-sm text-destructive fade-in-0 slide-in-from-top-1 motion-reduce:animate-none"
    >
      {children}
    </p>
  )
}

/** Nobody comes near the limit of these. */
const uncounted = ['email', 'url']

/** What `counted` adds to a text field. */
interface Counted {
  /** Counts a controlled `value` against `maxLength` while someone types. */
  counted?: boolean | undefined
}

function countOf({
  counted,
  type = 'text',
  value,
  maxLength,
}: Counted & { type?: string | undefined; value?: unknown; maxLength?: number | undefined }) {
  if (!counted || !maxLength || typeof value !== 'string' || uncounted.includes(type)) return null
  return <CharacterCount used={value.length} limit={maxLength} />
}

export function TextField({
  name,
  label,
  hint,
  error,
  required,
  counted,
  ...input
}: FieldProps & Counted & Omit<ComponentProps<typeof Input>, 'id' | 'name' | 'required'>) {
  return (
    <Field
      name={name}
      label={label}
      hint={hint}
      error={error}
      required={required}
      count={countOf({ counted, ...input })}
    >
      {(control) => <Input {...control} {...input} />}
    </Field>
  )
}

export function TextAreaField({
  name,
  label,
  hint,
  error,
  required,
  counted,
  ...textarea
}: FieldProps & Counted & Omit<ComponentProps<typeof Textarea>, 'id' | 'name' | 'required'>) {
  return (
    <Field
      name={name}
      label={label}
      hint={hint}
      error={error}
      required={required}
      count={countOf({ counted, ...textarea })}
    >
      {(control) => <Textarea {...control} {...textarea} />}
    </Field>
  )
}
