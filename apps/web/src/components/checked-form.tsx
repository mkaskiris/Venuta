import type { ReactNode } from 'react'

/** Plays on every refused submit, so pressing again with the same errors still shows a reaction. */
function replayErrors(form: HTMLFormElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const control of form.querySelectorAll('[aria-invalid=true]'))
    control.animate(
      { translate: ['0', '-5px', '4px', '-2px', '0'], easing: 'ease' },
      { duration: 320 },
    )
  for (const error of form.querySelectorAll('[data-slot=field-error]'))
    error.animate(
      { opacity: [0, 1], translate: ['0 -5px', '0'], easing: 'ease-out' },
      { duration: 280 },
    )
}

/**
 * The form element of an organizer's TanStack `form`, whose options come from `checkedBy`. A refused
 * submit moves the focus to the first invalid control.
 */
export function CheckedForm({
  form,
  children,
}: {
  form: { handleSubmit: () => Promise<void> }
  children: ReactNode
}) {
  return (
    <form
      method="post"
      noValidate
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault()
        const element = event.currentTarget
        await form.handleSubmit()
        const invalid = element.querySelector<HTMLElement>('[aria-invalid=true]')
        if (!invalid) return
        invalid.focus()
        replayErrors(element)
      }}
    >
      {children}
    </form>
  )
}
