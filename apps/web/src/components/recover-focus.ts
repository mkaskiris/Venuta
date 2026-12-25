const isGone = (control: Element) =>
  !control.isConnected || control.matches(':disabled') || control.closest('[inert]') !== null

function partsAround(control: Element) {
  const parts: Element[] = []
  for (let part = control.parentElement; part && part !== document.body; part = part.parentElement)
    parts.push(part)
  return parts
}

/** Returns whether `heading` took the focus: a hidden one can't. */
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
 */
export function recoverLostFocus() {
  let control: Element | null = null
  // Noted early: once removed, a control no longer says where it was.
  let around: Element[] = []
  let waiting = false

  function onFocusIn({ target }: FocusEvent) {
    if (!(target instanceof Element)) return
    control = target
    // Then those of the controls before it, for a dialog whose opener went first.
    around = [
      ...new Set([...partsAround(target), ...around.filter(({ isConnected }) => isConnected)]),
    ]
  }

  function onFocusOut() {
    // Chromium sends this before it removes a control, so look after.
    queueMicrotask(() => {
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
