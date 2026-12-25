import { useCallback, useRef } from 'react'

/**
 * Moves the focus to `title` when a part of the page that holds it goes. `title` is the ref of a
 * heading with `tabIndex={-1}`, and `keepFocus` the ref of each part.
 */
export function useKeepFocus<Title extends HTMLElement = HTMLDivElement>() {
  const title = useRef<Title>(null)
  const keepFocus = useCallback(
    (part: HTMLElement | null) => () => {
      if (part?.contains(document.activeElement)) title.current?.focus({ preventScroll: true })
    },
    [],
  )
  return { title, keepFocus }
}
