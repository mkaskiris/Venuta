import { useEffect, useRef, useState } from 'react'

const typingPauseMs = 250

/**
 * The text of a search box, passed to `onSearch` once typing pauses, or at once when cleared.
 * Another filter that changes the same list searches with `takeText()`, which drops the waiting search.
 */
export function useSearchBox(onSearch: (text: string) => void) {
  const [text, setText] = useState('')
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(waiting.current), [])

  function type(next: string) {
    clearTimeout(waiting.current)
    setText(next)
    if (next.trim()) waiting.current = setTimeout(() => onSearch(next), typingPauseMs)
    else onSearch(next)
  }

  function takeText() {
    clearTimeout(waiting.current)
    return text
  }

  return { text, type, takeText }
}
