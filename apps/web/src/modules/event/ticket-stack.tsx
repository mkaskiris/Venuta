import type { TicketLook } from '@venuta/core/rules'
import { type PointerEvent, type ReactNode, useId, useRef, useState } from 'react'

type StackTicket = { id: string; look: TicketLook }

export type Stack<T extends StackTicket = StackTicket> = ReturnType<typeof useTicketStack<T>>

/**
 * The order of a stack's tickets: the chosen one, then the last ones chosen, then the rest. It
 * starts with `first`. When something else holds the choice, such as the page's address, `front`
 * is its id and `onChoose` changes it.
 */
export function useTicketStack<T extends StackTicket>(
  tickets: T[],
  {
    first,
    front,
    onChoose,
  }: {
    first?: string | undefined
    front?: string | undefined
    onChoose?: (id: string) => void
  } = {},
) {
  const [picked, setPicked] = useState(first === undefined ? [] : [first])
  const [pulled, setPulled] = useState<string | null>(null)
  const [pulling, setPulling] = useState(false)
  const [bumped, setBumped] = useState<string | null>(null)
  // A refetch can drop or add a ticket.
  const order = [
    ...new Set([
      ...(front === undefined ? [] : [front]),
      ...picked,
      ...tickets.map(({ id }) => id),
    ]),
  ]
    .map((id) => tickets.find((ticket) => ticket.id === id))
    .filter((ticket) => ticket !== undefined)
  const chosen = order[0]
  function pull(id: string) {
    setPicked([id, ...picked.filter((other) => other !== id)])
    setPulled(id)
    setPulling(true)
    setBumped(null)
  }
  function choose(id: string) {
    if (id === chosen?.id) return
    pull(id)
    onChoose?.(id)
  }
  return {
    tickets,
    order,
    chosen,
    /** The ticket on its way to the front. */
    pulled,
    /** Whether that ticket still moves; its shine plays on after. One that was dropped never lands. */
    pulling: pulling && tickets.some(({ id }) => id === pulled),
    /** The front ticket while it bounces. */
    bumped,
    choose,
    /** Moves the ticket like `choose`, for a link that changes `front` itself. */
    pull,
    /** Shows that one more of the ticket is in the Order. */
    add: (id: string) => (id === chosen?.id ? setBumped(id) : choose(id)),
    /** Ends the pull, or it would play again whenever a hidden stack shows. */
    land: () => {
      setPulled(null)
      setPulling(false)
    },
    stopPulling: () => setPulling(false),
    settle: () => setBumped(null),
  }
}

/** How far a finger or mouse goes sideways, in pixels, before it is a swipe and not a press. */
const swipeDistance = 36

/**
 * Tickets with the chosen one in front and two showing behind it. Pressing one, swiping and the
 * arrow keys choose another. It fills its container's width. With a `back` the front ticket can be
 * `turned` over: `onPress` is a press on it, and `onSwipe` replaces what a swipe does.
 */
export function TicketStack<T extends StackTicket>({
  stack: { tickets, order, chosen, pulled, pulling, bumped, choose, stopPulling, land, settle },
  label,
  nameOf,
  face,
  back = null,
  turned = false,
  onPress,
  onSwipe,
}: {
  stack: Stack<T>
  label: string
  /** What a screen reader calls the ticket; its face is hidden from it. */
  nameOf: (ticket: T) => string
  face: (ticket: T, front: boolean) => ReactNode
  back?: ReactNode
  turned?: boolean
  onPress?: (() => void) | undefined
  onSwipe?: ((way: 1 | -1) => void) | undefined
}) {
  const group = useId()
  const pressed = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)

  function step(way: 1 | -1) {
    const at = tickets.findIndex(({ id }) => id === chosen?.id)
    const next = tickets.at((at + way) % tickets.length)
    if (next) choose(next.id)
  }

  function endPress({ clientX, clientY }: PointerEvent) {
    if (!pressed.current) return
    const across = clientX - pressed.current.x
    const down = clientY - pressed.current.y
    pressed.current = null
    if (Math.abs(across) < swipeDistance || Math.abs(across) < Math.abs(down)) return
    swiped.current = true
    const swipe = onSwipe ?? step
    swipe(across < 0 ? 1 : -1)
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-slot="ticket-stack"
      className="ticket-stack"
      data-pulling={pulling || undefined}
      onPointerDown={({ clientX, clientY }) => {
        pressed.current = { x: clientX, y: clientY }
        swiped.current = false
      }}
      onPointerUp={endPress}
      onPointerCancel={() => {
        pressed.current = null
      }}
      onClickCapture={(click) => {
        // A mouse that swiped also clicks the ticket it ends on. Stopped too, because React reads a
        // radio's change from the click itself, prevented or not.
        if (swiped.current) {
          click.preventDefault()
          click.stopPropagation()
        }
        swiped.current = false
      }}
      onAnimationEnd={({ animationName }) => {
        if (animationName === 'ticket-pull') stopPulling()
        // It outlasts the pull itself.
        if (animationName === 'ticket-shine') land()
        if (animationName === 'ticket-bump') settle()
      }}
    >
      {tickets.map((ticket) => {
        const position = order.indexOf(ticket)
        const front = position === 0
        return (
          <div
            key={ticket.id}
            className="ticket-slot"
            data-position={Math.min(position, 3)}
            data-pulled={ticket.id === pulled || undefined}
            data-bumped={ticket.id === bumped || undefined}
            data-turned={(front && turned) || undefined}
            onPointerMove={front ? tilt : undefined}
            onPointerLeave={untilt}
          >
            <input
              type="radio"
              name={group}
              checked={front}
              onChange={() => choose(ticket.id)}
              // Also a press on the ticket already in front, which changes nothing.
              onClick={front ? onPress : undefined}
              onKeyDown={(event) => {
                // Browsers ignore Space on a radio that is already checked.
                if (!front || !onPress || event.repeat || event.key !== ' ') return
                event.preventDefault()
                onPress()
              }}
              aria-label={nameOf(ticket)}
              className="peer absolute inset-0 z-1 size-full cursor-pointer appearance-none opacity-0"
            />
            <div className="ticket-tilt rounded-2xl peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring">
              <div aria-hidden="true">{face(ticket, front)}</div>
              {front && back ? (
                <div className="ticket-back" aria-hidden={!turned}>
                  {back}
                </div>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Turns the ticket towards the mouse, and moves its shine with it. */
function tilt({ pointerType, currentTarget: slot, clientX, clientY }: PointerEvent<HTMLElement>) {
  if (pointerType !== 'mouse') return
  const box = slot.getBoundingClientRect()
  const x = (clientX - box.left) / box.width
  const y = (clientY - box.top) / box.height
  slot.style.setProperty('--tilt-y', `${(x - 0.5) * 16}deg`)
  slot.style.setProperty('--tilt-x', `${(0.5 - y) * 12}deg`)
  slot.style.setProperty('--shine', `${100 - x * 100}%`)
}

function untilt({ currentTarget: slot }: PointerEvent<HTMLElement>) {
  for (const property of ['--tilt-x', '--tilt-y', '--shine']) slot.style.removeProperty(property)
}

/** A dot per ticket, the chosen one wide and in its look. A press on one chooses it. */
export function StackDots({ stack: { tickets, chosen, choose } }: { stack: Stack }) {
  if (tickets.length < 2) return null
  return (
    // The stack's radios do the same for a keyboard and a screen reader.
    <div aria-hidden="true" className="-my-2 flex flex-wrap justify-center">
      {tickets.map(({ id, look }) => (
        <button
          key={id}
          type="button"
          tabIndex={-1}
          onClick={() => choose(id)}
          className="cursor-pointer px-1 py-2"
        >
          <span
            data-look={look}
            className={`block h-2 rounded-full transition-[width] duration-300 motion-reduce:transition-none ${id === chosen?.id ? 'w-5.5 [background:var(--look)]' : 'w-2 bg-muted-foreground/45'}`}
          />
        </button>
      ))}
    </div>
  )
}
