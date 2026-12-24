import { type ReactNode, useEffect, useRef, useState } from 'react'
import { m } from '#/paraglide/messages'

/** Opens and closes a `TicketSheet` from elsewhere on the page. */
export function useTicketSheet() {
  const ref = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    // On a wide screen the same dialog is part of the page, so it can't stay open over it.
    const wide = window.matchMedia('(min-width: 64rem)')
    const close = () => ref.current?.close()
    wide.addEventListener('change', close)
    return () => wide.removeEventListener('change', close)
  }, [])

  useEffect(() => {
    // A phone's keyboard covers the page without resizing it, so the sheet moves above it.
    const visible = window.visualViewport
    if (!open || !visible) return
    const stayVisible = () => {
      const zoomed = visible.scale > 1
      const covered = window.innerHeight - visible.offsetTop - visible.height
      ref.current?.style.setProperty('--covered', `${zoomed ? 0 : Math.max(0, covered)}px`)
      ref.current?.style.setProperty('--visible', zoomed ? '100dvh' : `${visible.height}px`)
    }
    stayVisible()
    visible.addEventListener('resize', stayVisible)
    visible.addEventListener('scroll', stayVisible)
    return () => {
      visible.removeEventListener('resize', stayVisible)
      visible.removeEventListener('scroll', stayVisible)
    }
  }, [open])

  return {
    show() {
      ref.current?.showModal()
      setOpen(true)
    },
    dialog: { ref, open, onClose: () => setOpen(false) },
  }
}

/**
 * The ticket choice: a card in the page on a wide screen, and on a phone a sheet that opens from the
 * bottom. One element for both, so closing the sheet keeps everything filled in.
 */
export function TicketSheet({
  dialog: { ref, open, onClose },
  children,
}: {
  dialog: ReturnType<typeof useTicketSheet>['dialog']
  children: ReactNode
}) {
  const pressedOutside = useRef(false)
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the browser closes a modal dialog on Escape.
    <dialog
      ref={ref}
      // A wide screen shows it without opening it, where it is no dialog.
      {...(open ? { 'aria-label': m.events_public_tickets() } : { role: 'presentation' })}
      onClose={onClose}
      onPointerDown={({ currentTarget, clientX, clientY }) => {
        const { left, right, top, bottom } = currentTarget.getBoundingClientRect()
        pressedOutside.current =
          clientX < left || clientX > right || clientY < top || clientY > bottom
      }}
      onClick={() => {
        // Not where the click ends: dragging out of a field to select its text ends outside too.
        if (open && pressedOutside.current) ref.current?.close()
      }}
      className="ticket-sheet w-full text-foreground max-lg:fixed max-lg:inset-x-0 max-lg:top-auto max-lg:bottom-(--covered,0px) max-lg:mx-auto max-lg:max-h-[min(88dvh,var(--visible,100dvh))] max-lg:scroll-pb-24 max-lg:max-w-xl max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:rounded-t-xl max-lg:bg-popover lg:static lg:block lg:max-h-none lg:max-w-none lg:card-surface"
    >
      <button
        type="button"
        aria-label={m.dialog_close()}
        onClick={() => ref.current?.close()}
        className="sticky top-0 z-10 flex h-8 w-full cursor-pointer items-center justify-center lg:hidden"
      >
        <span className="h-1.25 w-10 rounded-full bg-muted-foreground" />
      </button>
      {children}
    </dialog>
  )
}
