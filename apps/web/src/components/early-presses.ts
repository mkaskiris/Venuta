declare global {
  interface Window {
    playEarlyPresses?: () => void
  }
}

// Holds presses on controls until `window.playEarlyPresses` plays each control back once, in order.
// Its source is sent as an inline script, so it can't use anything from outside itself.
export function holdEarlyPresses() {
  const held = new Set<HTMLElement>()
  let live = false
  let playing = false
  let pressing = false // Held from its start, so its click is too, even once live.

  function press(control: HTMLElement) {
    if (!control.isConnected || control.matches(':disabled')) return
    const { left, top, width, height } = control.getBoundingClientRect()
    playing = true
    // React hydrates the control on the first of these. On the click it would miss a radio's change.
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'])
      control.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerType: 'mouse',
          isPrimary: true,
          clientX: left + width / 2,
          clientY: top + height / 2,
        }),
      )
    control.click()
    playing = false
  }

  async function play() {
    for (const control of held) {
      press(control)
      // React renders this press before the next one.
      await new Promise((resolve) => setTimeout(resolve))
    }
    held.clear()
  }

  function hold(event: Event) {
    if (playing) return
    const holding = !live || held.size > 0
    if (event.type === 'pointerdown') pressing = holding
    if (!holding && !pressing) return
    const { target } = event
    const pressed =
      target instanceof Element ? target.closest('a[href], button, input, label') : null
    const control = pressed instanceof HTMLLabelElement ? pressed.control : pressed
    if (!(control instanceof HTMLElement)) return
    if (!control.matches('button, [type=radio], [type=checkbox]')) return
    event.stopImmediatePropagation()
    if (event.type !== 'click') return
    event.preventDefault()
    pressing = false
    // Choosing A, B and A again ends at A.
    if (control.matches('[type=radio]')) held.delete(control)
    held.add(control)
    if (!holding) play()
  }

  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
    window.addEventListener(type, hold, { capture: true })
  window.playEarlyPresses = () => {
    live = true
    play()
  }
}
