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
      className="ticket-sheet w-full text-foreground max-lg:fixed max-lg:inset-x-0 max-lg:top-auto max-lg:bottom-0 max-lg:mx-auto max-lg:max-h-[88dvh] max-lg:max-w-xl max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:rounded-t-xl max-lg:bg-popover lg:static lg:block lg:max-h-none lg:max-w-none lg:rounded-lg lg:border lg:bg-card lg:shadow-card lg:backdrop-blur-lg lg:backdrop-saturate-130"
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
