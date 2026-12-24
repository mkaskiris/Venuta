import type { ComponentProps, ReactNode } from 'react'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'

/** A labelled text input with an optional hint or error. `name` is also the input's id. */
export function TextField({
  name,
  label,
  hint,
  error,
  ...input
}: { name: string; label: string; hint?: ReactNode; error?: string | null } & Omit<
  ComponentProps<typeof Input>,
  'id' | 'name'
>) {
  const hintId = `${name}-hint`
  const errorId = `${name}-error`
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined}
        {...input}
      />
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
