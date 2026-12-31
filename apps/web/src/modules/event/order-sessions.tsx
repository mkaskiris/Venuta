import {
  type Admission,
  asksForSessions,
  choicesInOrder,
  hasSessionsToChoose,
  type OfferedSession,
  type SeenSession,
  type SessionChoice,
  sessionNumber,
  startingPicks,
} from '@venuta/core/rules'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import type { Event } from '#/modules/event/event.queries'
import { SessionPicker } from '#/modules/event/session-picker'
import { m } from '#/paraglide/messages'

type Seat = {
  key: string
  number: number
  ticketTypeId: string
  type: string
  admits: Admission
  sessions: OfferedSession[]
  /** Whether an Order was refused as it covers fewer Sessions now, which the step then shows. */
  relisted: boolean
}

type ChoosingTicket = Seat & { choices: SessionChoice[]; picked: string[] }

/** `picks` as the Buyer sees them now: those of `sessions` still there. */
function seen(sessions: OfferedSession[], picks: string[]): SeenSession[] {
  return sessions
    .filter(({ id }) => picks.includes(id))
    .map(({ id, day, startsAt, endsAt }) => ({ id, day, startsAt, endsAt }))
}

function missingOf({ admits, picked }: ChoosingTicket) {
  return admits.kind === 'sessions' ? admits.count - picked.length : 0
}

/**
 * The Sessions the Buyer chooses for each ticket before the Order is placed. Its `tickets` are all
 * those with any to choose, so the places left count the whole Order.
 */
export function useOrderSessions(
  seats: Seat[],
  agendaShown: boolean,
  onOpen: (ticket: Seat) => void,
) {
  const [stage, setStage] = useState<'choosing' | 'chosen' | null>(null)
  // As the Buyer last saw them. A refetch mustn't move or drop one on a ticket that isn't shown.
  const [picks, setPicks] = useState<Record<string, SeenSession[]>>({})
  const [openKey, setOpenKey] = useState<string | null>(null)
  // The tickets whose new list the Buyer hasn't been shown yet, as they can jump past one.
  const [unshown, setUnshown] = useState<string[]>([])
  const [refusedKey, setRefusedKey] = useState<string | null>(null)
  const offered = seats.filter(
    ({ sessions, relisted }) => hasSessionsToChoose(sessions) || (relisted && sessions.length > 0),
  )
  // One deleted, moved to another day, opened to everyone or taken off the list since it was picked can't be unticked.
  const kept = Object.fromEntries(
    offered.flatMap(({ key, admits, sessions }) => {
      const ids = picks[key]?.map(({ id }) => id)
      if (!ids) return []
      const left = sessions.filter(
        ({ id, refusal }) => ids.includes(id) && refusal !== 'open' && refusal !== 'separate',
      )
      const most = admits.kind === 'sessions' ? admits.count : left.length
      return [[key, left.slice(0, most).map(({ id }) => id)]]
    }),
  )
  const tickets = offered.map((seat): ChoosingTicket => {
    const others = offered.filter((other) => other !== seat).map(({ key }) => kept[key] ?? [])
    return {
      ...seat,
      choices: choicesInOrder(seat.sessions, others),
      picked: kept[seat.key] ?? [],
    }
  })
  const openTicket = tickets.find(({ key }) => key === openKey) ?? tickets[0]
  const at = openTicket ? tickets.indexOf(openTicket) : 0

  function show(ticket: Seat) {
    setOpenKey(ticket.key)
    setUnshown((keys) => keys.filter((key) => key !== ticket.key))
    onOpen(ticket)
  }

  /** What each ticket showed as picked: the open one as it is now, the others when they were left. */
  function shownPicks() {
    const shown = { ...picks }
    // Its Buyer was told, and it has nothing left to show.
    if (refusedKey && !offered.some(({ key }) => key === refusedKey)) delete shown[refusedKey]
    if (openTicket) shown[openTicket.key] = seen(openTicket.sessions, openTicket.picked)
    return shown
  }

  /** What an Order sent now has for each ticket. */
  const current = () => (stage === 'chosen' ? picks : shownPicks())

  function open(ticket: Seat) {
    setPicks(shownPicks())
    show(ticket)
  }

  return {
    tickets,
    openTicket,
    previous: tickets[at - 1],
    following:
      tickets[at + 1] ??
      tickets.find(
        (ticket) =>
          ticket !== openTicket && (missingOf(ticket) > 0 || unshown.includes(ticket.key)),
      ),
    missing: openTicket ? missingOf(openTicket) : 0,
    asks:
      offered.some(({ relisted }) => relisted) ||
      asksForSessions(
        seats.map((seat) => ({ ...seat, picks: picks[seat.key]?.map(({ id }) => id) })),
      ),
    /** Whether the step shows. A hidden agenda leaves it with nothing to choose. */
    choosing: stage === 'choosing' && tickets.length > 0,
    chosen: stage === 'chosen',
    open,
    /** Opens the first ticket of the Ticket Type `id`, if the Order has one with Sessions. */
    openType(id: string) {
      const first = tickets.find(({ ticketTypeId }) => ticketTypeId === id)
      if (first) open(first)
    },
    pick(ticket: ChoosingTicket, ids: string[]) {
      setPicks({ ...picks, [ticket.key]: seen(ticket.sessions, ids) })
    },
    start() {
      const started = startingPicks(offered, kept)
      const given = offered.flatMap(({ key, sessions }) =>
        started[key] === kept[key] ? [] : [[key, seen(sessions, started[key] ?? [])]],
      )
      setPicks({ ...picks, ...Object.fromEntries(given) })
      setStage('choosing')
      setUnshown(offered.flatMap(({ key, relisted }) => (relisted ? [key] : [])))
      if (offered[0]) show(offered[0])
    },
    reopen() {
      setStage('choosing')
      if (openTicket) show(openTicket)
    },
    /** Shows the refused `ticket` again, as its Sessions are now. */
    refuse(ticket: Seat | undefined) {
      setPicks(current())
      setStage('choosing')
      if (!ticket) return
      setRefusedKey(ticket.key)
      show(ticket)
    },
    /** Whether the Buyer picked the Session `id` for a ticket of the Ticket Type `typeId`. */
    hasPicked: (typeId: string, id: string) =>
      Object.entries(picks).some(
        ([key, list]) => key.startsWith(`${typeId}-`) && list.some((pick) => pick.id === id),
      ),
    /** Leaves the step for the next, keeping exactly what each ticket showed as picked. */
    finish() {
      setPicks(shownPicks())
      setStage('chosen')
    },
    skip: () => setStage(null),
    clear() {
      setStage(null)
      setPicks({})
    },
    /** What to send for each of the tickets `keys`, or undefined for their automatic ones. */
    sent(keys: string[]) {
      if (!stage || (stage === 'choosing' && !agendaShown)) return undefined
      const shown = current()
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
  const { type, admits, choices, picked } = openTicket
  const copied = previous?.picked ?? []
  const canCopy =
    previous !== undefined &&
    (admits.kind !== 'sessions' || copied.length === admits.count) &&
    (copied.length !== picked.length || copied.some((id) => !picked.includes(id))) &&
    copied.every(
      (id) =>
        picked.includes(id) ||
        choices.some((choice) => choice.id === id && choice.refusal === null),
    )

  function change(ids: string[]) {
    if (openTicket) pick(openTicket, ids)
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
          {admits.kind === 'sessions'
            ? m.registration_sessions_pick({ count: admits.count })
            : m.registration_sessions_hint()}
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
        number={sessionNumber(admits)}
        asksToChoose={admits.kind !== 'sessions'}
        pending={pending}
        onPick={change}
      />
    </div>
  )
}
