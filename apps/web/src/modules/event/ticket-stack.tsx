import { type PointerEvent, useId, useRef, useState } from 'react'
import { priceLabel } from '#/modules/event/price'
import { Ticket } from '#/modules/event/ticket'
import type { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'

type EventPage = Awaited<ReturnType<typeof client.event.getPublished>>['event']
type TicketType = EventPage['ticketTypes'][number]

export type Stack = ReturnType<typeof useTicketStack>

/** The order of an Event's Ticket Types in its stack: the chosen one, then the last ones chosen, then the rest. */
export function useTicketStack(ticketTypes: TicketType[]) {
  const [picked, setPicked] = useState(() => {
    const first = ticketTypes.find((type) => !type.soldOut) ?? ticketTypes[0]
    return first ? [first.id] : []
  })
  const [pulled, setPulled] = useState<string | null>(null)
  const [bumped, setBumped] = useState<string | null>(null)
  // A refetch can drop or add a Ticket Type.
  const order = [...new Set([...picked, ...ticketTypes.map(({ id }) => id)])]
    .map((id) => ticketTypes.find((type) => type.id === id))
    .filter((type) => type !== undefined)
  const chosen = order[0]
  function choose(id: string) {
    if (id === chosen?.id) return
    setPicked([id, ...picked.filter((other) => other !== id)])
    setPulled(id)
    setBumped(null)
  }
  return {
    ticketTypes,
    order,
    chosen,
    /** The ticket on its way to the front. */
    pulled,
    /** The front ticket while it bounces. */
    bumped,
    choose,
    /** Shows that one more of the Ticket Type is in the Order. */
    add: (id: string) => (id === chosen?.id ? setBumped(id) : choose(id)),
    /** Ends the pull, or it would play again whenever a hidden stack shows. */
    land: () => setPulled(null),
    settle: () => setBumped(null),
  }
}

/** How far a finger or mouse goes sideways, in pixels, before it is a swipe and not a press. */
const swipeDistance = 36

/**
 * The Event's tickets with the chosen one in front and two showing behind it. Pressing one,
 * swiping and the arrow keys choose another. It fills its container's width. The front ticket says how
 * many of it are in the Order, and `attendee` puts a name on the ticket of its Ticket Type.
 */
export function TicketStack({
  stack: { ticketTypes, order, chosen, pulled, bumped, choose, land, settle },
  event: { org, startsAt, timeZone, currency, bannerUrl },
  quantities,
  attendee,
}: {
  stack: Stack
  quantities: Record<string, number>
  attendee: { ticketTypeId: string; name: string } | null
  event: Pick<EventPage, 'org' | 'startsAt' | 'timeZone' | 'currency' | 'bannerUrl'>
}) {
  const group = useId()
  const pressed = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)

  function endPress({ clientX, clientY }: PointerEvent) {
    if (!pressed.current) return
    const across = clientX - pressed.current.x
    const down = clientY - pressed.current.y
    pressed.current = null
    if (Math.abs(across) < swipeDistance || Math.abs(across) < Math.abs(down)) return
    swiped.current = true
    const at = ticketTypes.findIndex(({ id }) => id === chosen?.id)
    const next = ticketTypes.at((at + (across < 0 ? 1 : -1)) % ticketTypes.length)
    if (next) choose(next.id)
  }

  return (
    <div
      role="radiogroup"
      aria-label={m.ticket_types_title()}
      data-slot="ticket-stack"
      className="ticket-stack"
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
        // It outlasts the pull itself.
        if (animationName === 'ticket-shine') land()
        if (animationName === 'ticket-bump') settle()
      }}
    >
      {ticketTypes.map((type) => {
        const position = order.indexOf(type)
        const front = position === 0
        return (
          <div
            key={type.id}
            className="ticket-slot"
            data-position={Math.min(position, 3)}
            data-pulled={type.id === pulled || undefined}
            data-bumped={type.id === bumped || undefined}
            onPointerMove={front ? tilt : undefined}
            onPointerLeave={untilt}
          >
            <input
              type="radio"
              name={group}
              checked={front}
              onChange={() => choose(type.id)}
              aria-label={[
                type.name,
                priceLabel(type.priceCents, currency),
                type.soldOut ? m.registration_sold_out() : null,
              ]
                .filter(Boolean)
                .join(', ')}
              className="peer absolute inset-0 z-1 size-full cursor-pointer appearance-none opacity-0"
            />
            <div
              aria-hidden="true"
              className="ticket-tilt rounded-2xl peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring"
            >
              <Ticket
                look={type.look}
                orgName={org.name}
                ticketType={type.name}
                startsAt={startsAt}
                timeZone={timeZone}
                bannerUrl={bannerUrl}
                soldOut={type.soldOut}
                attendeeName={attendee?.ticketTypeId === type.id ? attendee.name : ''}
                quantity={front ? (quantities[type.id] ?? 0) : 0}
              />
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

/** A dot per Ticket Type, the chosen one wide and in its look. */
export function StackDots({ stack: { ticketTypes, chosen } }: { stack: Stack }) {
  if (ticketTypes.length < 2) return null
  return (
    <div aria-hidden="true" className="flex flex-wrap justify-center gap-2">
      {ticketTypes.map(({ id, look }) => (
        <span
          key={id}
          data-look={look}
          className={`h-2 rounded-full transition-[width] duration-300 motion-reduce:transition-none ${id === chosen?.id ? 'w-5.5 [background:var(--look)]' : 'w-2 bg-muted-foreground/45'}`}
        />
      ))}
    </div>
  )
}
