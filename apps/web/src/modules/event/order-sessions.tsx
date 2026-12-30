import {
  asksForSessions,
  choicesInOrder,
  hasSessionsToChoose,
  type OfferedSession,
  type SessionChoice,
  startingPicks,
} from '@venuta/core/rules'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import type { Event } from '#/modules/event/event.queries'
import { isIncluded, SessionPicker } from '#/modules/event/session-picker'
import { m } from '#/paraglide/messages'

type Seat = {
  key: string
  number: number
  ticketTypeId: string
  type: string
  sessions: OfferedSession[]
}

type ChoosingTicket = Seat & { choices: SessionChoice[]; picked: string[] }

/**
 * The Sessions the Buyer chooses for each ticket of the Order before it is placed. Its tickets are
 * those with any to choose, so the places left count the whole Order. Calls `onOpen` with each one
 * it opens.
 */
export function useOrderSessions(seats: Seat[], onOpen: (ticket: Seat) => void) {
  const [stage, setStage] = useState<'choosing' | 'chosen' | null>(null)
  const [picks, setPicks] = useState<Record<string, string[]>>({})
  const [openKey, setOpenKey] = useState<string | null>(null)
  const offered = seats.filter(({ sessions }) => hasSessionsToChoose(sessions))
  const tickets = offered.map((seat): ChoosingTicket => {
    const others = offered.filter((other) => other !== seat).map(({ key }) => picks[key] ?? [])
    const choices = choicesInOrder(seat.sessions, others)
    // One deleted or opened to everyone since it was picked is no longer there to untick.
    const picked = choices.filter(
      (choice) => picks[seat.key]?.includes(choice.id) && !isIncluded(choice),
    )
    return { ...seat, choices, picked: picked.map(({ id }) => id) }
  })
  const openTicket = tickets.find(({ key }) => key === openKey) ?? tickets[0]
  const at = openTicket ? tickets.indexOf(openTicket) : 0

  function open(ticket: Seat) {
    setOpenKey(ticket.key)
    onOpen(ticket)
  }

  return {
    tickets,
    openTicket,
    previous: tickets[at - 1],
    following: tickets[at + 1],
    asks: asksForSessions(seats),
    /** Whether the step shows. A hidden agenda leaves it with nothing to choose. */
    choosing: stage === 'choosing' && tickets.length > 0,
    chosen: stage === 'chosen',
    open,
    pick: (key: string, ids: string[]) => setPicks({ ...picks, [key]: ids }),
    /** Opens the step at the first ticket, with the automatic ones picked on each new one. */
    start() {
      setPicks({ ...picks, ...startingPicks(offered, picks) })
      setStage('choosing')
      if (offered[0]) open(offered[0])
    },
    reopen(ticket: Seat | undefined = openTicket) {
      setStage('choosing')
      if (ticket) open(ticket)
    },
    /** Leaves the step for the next, keeping exactly what each ticket showed as picked. */
    finish() {
      setPicks(Object.fromEntries(tickets.map(({ key, picked }) => [key, picked])))
      setStage('chosen')
    },
    /** Goes on without the step. What was picked stays for when it shows again. */
    skip: () => setStage(null),
    clear() {
      setStage(null)
      setPicks({})
    },
    /** What to send for each of the tickets `keys`, or undefined for their automatic ones. */
    sent(keys: string[]) {
      if (!stage) return undefined
      const shown =
        stage === 'chosen'
          ? picks
          : Object.fromEntries(tickets.map(({ key, picked }) => [key, picked]))
      return keys.some((key) => shown[key]) ? keys.map((key) => shown[key] ?? []) : undefined
    },
  }
}

export function OrderSessions({
  sessions: { tickets, openTicket, previous, open, pick },
  event,
  pending,
  onPick,
}: {
  sessions: ReturnType<typeof useOrderSessions>
  event: Pick<Event, 'startsAt' | 'endsAt' | 'timeZone'>
  pending: boolean
  onPick: () => void
}) {
  if (!openTicket) return null
  const { key, type, choices, picked } = openTicket
  const copied = previous?.picked ?? []
  const canCopy =
    previous !== undefined &&
    (copied.length !== picked.length || copied.some((id) => !picked.includes(id))) &&
    copied.every(
      (id) =>
        picked.includes(id) ||
        choices.some((choice) => choice.id === id && choice.refusal === null),
    )

  function change(ids: string[]) {
    pick(key, ids)
    onPick()
  }

  return (
    <div className="border-b">
      <div className="grid gap-3 px-6 pb-4">
        {tickets.length > 1 ? (
          <div className="flex flex-wrap gap-2">
            {tickets.map((ticket) => (
              <Button
                key={ticket.key}
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={ticket === openTicket}
                pending={pending}
                onClick={() => open(ticket)}
              >
                {m.registration_ticket_number({ ticket: ticket.number })}
              </Button>
            ))}
          </div>
        ) : null}
        <p className="text-sm text-muted-foreground wrap-anywhere">
          <span className="font-semibold text-foreground">{type}</span>
          {' · '}
          {m.registration_sessions_hint()}
        </p>
        {canCopy ? (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              pending={pending}
              onClick={() => change(copied)}
            >
              {m.registration_sessions_same({ ticket: previous.number })}
            </Button>
          </div>
        ) : null}
      </div>
      <SessionPicker
        event={event}
        choices={choices}
        picked={picked}
        asksToChoose
        pending={pending}
        onPick={change}
      />
    </div>
  )
}
