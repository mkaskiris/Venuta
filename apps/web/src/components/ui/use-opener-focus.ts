import { useRef } from "react"

type FocusHandler = ((event: Event) => void) | undefined

/**
 * Gives the focus back, when a dialog closes, to what had it when the dialog opened. Radix gives it
 * back only to the dialog's own trigger, and does so after this.
 */
export function useOpenerFocus({
  onOpenAutoFocus,
  onCloseAutoFocus,
}: {
  onOpenAutoFocus?: FocusHandler
  onCloseAutoFocus?: FocusHandler
}) {
  const opener = useRef<Element | null>(null)
  return {
    onOpenAutoFocus: (event: Event) => {
      opener.current = document.activeElement
      onOpenAutoFocus?.(event)
    },
    onCloseAutoFocus: (event: Event) => {
      onCloseAutoFocus?.(event)
      if (event.defaultPrevented) return
      if (opener.current instanceof HTMLElement) opener.current.focus()
    },
  }
}
