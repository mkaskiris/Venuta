import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { z } from 'zod'
import { TextField } from '#/components/text-field'
import { m } from '#/paraglide/messages'

const emailAddress = z.email()

/**
 * The input of every form that asks for an email: refuses, under the field, an address the server
 * would. A `noValidate` form passes `checked` once it wants the problem shown.
 */
export function EmailField({
  checked = false,
  value,
  defaultValue = '',
  onChange,
  ...input
}: Omit<
  ComponentProps<typeof TextField>,
  'type' | 'error' | 'onInvalid' | 'ref' | 'value' | 'defaultValue'
> & { checked?: boolean; value?: string; defaultValue?: string | undefined }) {
  const ref = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState(defaultValue)
  const [refused, setRefused] = useState<string | null>(null)
  const address = value ?? typed
  const valid = emailAddress.safeParse(address).success
  // An empty field is left to `required`: an autofill React misses must not keep the form blocked.
  const problem = address && !valid ? m.auth_invalid_email() : ''

  // The browser also refuses a few addresses the server accepts, such as `ada@acme-.example`.
  const shown = address === refused || (!valid && (checked || refused !== null))

  useEffect(() => ref.current?.setCustomValidity(problem), [problem])

  useEffect(() => {
    const form = ref.current?.form
    const forget = () => {
      setTyped(defaultValue)
      setRefused(null)
    }
    form?.addEventListener('reset', forget)
    return () => form?.removeEventListener('reset', forget)
  }, [defaultValue])

  return (
    <TextField
      {...input}
      ref={ref}
      type="email"
      {...(value === undefined ? { defaultValue } : { value })}
      onChange={(change) => {
        setTyped(change.target.value)
        onChange?.(change)
      }}
      error={shown ? m.auth_invalid_email() : null}
      onInvalid={(invalid) => {
        invalid.preventDefault()
        flushSync(() => setRefused(address))
        invalid.currentTarget.focus()
      }}
    />
  )
}
