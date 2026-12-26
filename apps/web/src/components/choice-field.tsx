import { type ReactNode, useId } from 'react'
import { FieldError } from '#/components/text-field'
import { Segment, Segments } from '#/components/ui/segments'

/** A field whose few `choices` stand side by side. */
export function ChoiceField<Value extends string>({
  name,
  label,
  labelHidden = false,
  hint,
  error,
  choices,
  value,
  onChange,
  onSettled,
  disabled,
}: {
  name: string
  label: string
  /** For screen readers only, where the choices explain themselves. */
  labelHidden?: boolean
  hint?: string | undefined
  error: string | null
  choices: readonly { value: Value; label: ReactNode }[]
  value: Value
  onChange: (value: Value) => void
  onSettled: () => void
  disabled?: boolean
}) {
  const id = useId()
  const described =
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className="min-w-0 space-y-1.5">
      <p
        id={`${id}-label`}
        className={labelHidden ? 'sr-only' : 'text-sm leading-tight font-semibold'}
      >
        {label}
      </p>
      <Segments aria-labelledby={`${id}-label`} aria-describedby={described}>
        {choices.map((choice) => (
          <Segment
            key={choice.value}
            name={name}
            value={choice.value}
            checked={choice.value === value}
            onChange={() => onChange(choice.value)}
            onBlur={onSettled}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
          >
            {choice.label}
          </Segment>
        ))}
      </Segments>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  )
}
