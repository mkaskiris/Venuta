const headings = 'h1, h2, h3, h4, h5, h6'

const isGone = (control: Element) =>
  control.matches(':disabled') || control.closest('[inert]') !== null || !control.checkVisibility()

function focusHeading(heading: HTMLElement) {
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1
  heading.focus({ preventScroll: true })
  return document.activeElement === heading
}

/**
 * When the control with the focus goes away and nothing else takes the focus, moves it to the first
 * visible heading in the closest part of the page left, one after the control only as a last resort.
 */
export function recoverLostFocus() {
  const { body } = document
  let control: Element | null = null
  let below = new WeakSet<Element>()
  let around = new Map<Element, WeakSet<Element>>()
  let waiting = false

  function note(focused: Element) {
    control = focused
    below = new WeakSet(
      [...body.querySelectorAll(headings)].filter(
        (heading) => focused.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    )
    const before = around
    around = new Map()
    for (let part = focused.parentElement; part && part !== body; part = part.parentElement)
      around.set(part, below)
    // Then around the controls before it, for a dialog whose opener went first.
    for (const [part, theirs] of before)
      if (part.isConnected && !around.has(part)) around.set(part, theirs)
  }

  function recover() {
    waiting = false
    if (!control || !isGone(control)) return
    const { activeElement } = document
    if (activeElement && activeElement !== body && activeElement !== control) return
    const found = [...around, [body, below] as const].flatMap(([part, after]) =>
      [...part.querySelectorAll<HTMLElement>(headings)].map((heading) => ({
        heading,
        isBelow: after.has(heading),
      })),
    )
    const focusFirst = (isBelow: boolean) =>
      found.some((each) => each.isBelow === isBelow && focusHeading(each.heading))
    if (!focusFirst(false)) focusFirst(true)
  }

  function recoverSoon() {
    if (waiting || !control || !isGone(control)) return
    waiting = true
    // Closing dialogs and menus, and effects, move the focus themselves first.
    requestAnimationFrame(() => setTimeout(recover))
  }

  function onFocusIn({ target }: FocusEvent) {
    if (target instanceof Element) note(target)
  }

  function onPress() {
    // The press moves the focus after this. On the page's background, the person left the control.
    setTimeout(() => {
      if (document.activeElement === body && control && !isGone(control)) control = null
    })
  }

  if (document.activeElement && document.activeElement !== body) note(document.activeElement)
  const changes = new MutationObserver(recoverSoon)
  changes.observe(body, {
    subtree: true,
    childList: true,
    attributeFilter: ['disabled', 'inert'],
  })
  const listening = new AbortController()
  const { signal } = listening
  document.addEventListener('focusin', onFocusIn, { signal })
  document.addEventListener('mousedown', onPress, { signal, capture: true })
  // A stylesheet can hide the control, at once or once it has slid out.
  document.addEventListener('focusout', recoverSoon, { signal })
  document.addEventListener('transitionend', recoverSoon, { signal })
  return () => {
    listening.abort()
    changes.disconnect()
  }
}
