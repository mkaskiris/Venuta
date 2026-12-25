/** The browser takes the focus from a control like this, and gives it to nothing. */
const isGone = (control: Element) =>
  !control.isConnected || control.matches(':disabled') || control.closest('[inert]') !== null

function partsAround(control: Element) {
  const parts: Element[] = []
  for (let part = control.parentElement; part && part !== document.body; part = part.parentElement)
    parts.push(part)
  return parts
}

/** Whether `heading` took the focus: one that is hidden, or behind a modal dialog, can't. */
function focusHeading(heading: HTMLElement) {
  const focusable = heading.hasAttribute('tabindex')
  if (!focusable) heading.tabIndex = -1
  heading.focus({ preventScroll: true })
  const focused = document.activeElement === heading
  if (!focusable) {
    const restore = () => heading.removeAttribute('tabindex')
    if (focused) heading.addEventListener('blur', restore, { once: true })
    else restore()
  }
  return focused
}

/**
 * When the control with the focus leaves the page or becomes disabled, and nothing else takes the
 * focus, moves it to the first visible heading in the closest part of the page that is left.
 * Returns how to stop.
 */
export function recoverLostFocus() {
  let control: Element | null = null
  // Noted while the control is on the page: once removed, it no longer says where it was.
  let around: Element[] = []
  let waiting = false

  function onFocusIn({ target }: FocusEvent) {
    if (!(target instanceof Element)) return
    control = target
    // The parts around the control before it come after, for a dialog that is gone with its opener.
    around = [
      ...new Set([...partsAround(target), ...around.filter(({ isConnected }) => isConnected)]),
    ]
  }

  function onFocusOut() {
    // Chromium also says so just before it removes a control, so look once that is done.
    queueMicrotask(() => {
      // The person left it, by pressing the page's background for example.
      if (control && control !== document.activeElement && !isGone(control)) control = null
    })
  }

  function recover() {
    waiting = false
    if (!control || !isGone(control)) return
    const { activeElement, body } = document
    if (activeElement && activeElement !== body && activeElement !== control) return
    for (const part of [...around, body]) {
      if (!part.isConnected) continue
      for (const heading of part.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'))
        if (focusHeading(heading)) return
    }
  }

  const changes = new MutationObserver(() => {
    if (waiting || !control || !isGone(control)) return
    waiting = true
    // Closing dialogs and menus, and effects, move the focus themselves first.
    requestAnimationFrame(() => setTimeout(recover))
  })

  document.addEventListener('focusin', onFocusIn)
  document.addEventListener('focusout', onFocusOut)
  changes.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ['disabled', 'inert'],
  })
  return () => {
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('focusout', onFocusOut)
    changes.disconnect()
  }
}
