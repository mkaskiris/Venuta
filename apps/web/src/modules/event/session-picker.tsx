import { overlaps, rivalsOf, type SessionChoice, type SessionNumber } from '@venuta/core/rules'
import { Check } from 'lucide-react'
import { byHeadedDay, sessionTimes } from '#/modules/event/agenda-days'
import type { Event } from '#/modules/event/event.queries'
import { m } from '#/paraglide/messages'

/** Whether the ticket is let into the Session without choosing it. */
export function isIncluded({ held, refusal }: SessionChoice) {
  return refusal === 'open' && !held
}

export function isFixed({ held, started, checkedIn }: SessionChoice) {
  return held && (started || checkedIn)
}

/**
 * The Sessions of one ticket by day, with a tick on the `picked` ones. One that filled up or
 * started after it was picked can still be unpicked.
 */
export function SessionPicker({
  event,
  choices,
  picked,
  number = null,
  asksToChoose = false,
  readOnly = false,
  pending = false,
  onPick,
}: {
  event: Pick<Event, 'startsAt' | 'endsAt' | 'timeZone'>
  choices: SessionChoice[]
  picked: string[]
  /** With all of its Sessions picked, a ticket takes no other. A single one is replaced instead. */
  number?: SessionNumber | null
  /** Whether an unpicked one says which others at the same time it is a choice between. */
  asksToChoose?: boolean
  readOnly?: boolean
  pending?: boolean
  onPick: (picked: string[]) => void
}) {
  const swaps =
    number?.most === 1 && !choices.some((choice) => picked.includes(choice.id) && isFixed(choice))
  const isFull = !!number && !swaps && picked.length >= number.most
  return byHeadedDay(event, choices).map(({ day, heading, sessions }) => (
    <section key={day}>
      {heading ? <h3 className="border-t px-6 pt-4 pb-2 text-sm font-bold">{heading}</h3> : null}
      <ul>
        {sessions.map((choice) => (
          <li key={choice.id} className="border-t">
            <Row
              choice={choice}
              picked={picked.includes(choice.id)}
              locked={isFull && !picked.includes(choice.id)}
              rivals={choices.filter(
                (other) =>
                  other.id !== choice.id && picked.includes(other.id) && overlaps(choice, other),
              )}
              options={asksToChoose ? rivalsOf(choice, choices) : []}
              readOnly={readOnly}
              pending={pending}
              onToggle={() =>
                onPick(
                  picked.includes(choice.id)
                    ? picked.filter((id) => id !== choice.id)
                    : swaps
                      ? [choice.id]
                      : [...picked, choice.id],
                )
              }
            />
          </li>
        ))}
      </ul>
    </section>
  ))
}

const titlesOf = (sessions: SessionChoice[]) => sessions.map(({ title }) => title).join(', ')

function Row({
  choice,
  picked,
  locked,
  rivals,
  options,
  readOnly,
  pending,
  onToggle,
}: {
  choice: SessionChoice
  picked: boolean
  locked: boolean
  /** The other picked Sessions that run at the same time. */
  rivals: SessionChoice[]
  /** Named as the choice it is one of, when none is picked. */
  options: SessionChoice[]
  readOnly: boolean
  pending: boolean
  onToggle: () => void
}) {
  const { title, room, held, started, refusal, placesLeft } = choice
  const state = isIncluded(choice)
    ? m.sessions_included()
    : refusal === 'separate' && !held
      ? m.sessions_separate_ticket()
      : choice.checkedIn
        ? m.sessions_checked_in()
        : started
          ? m.sessions_started()
          : refusal === 'full' && !held
            ? m.sessions_full()
            : null
  const tickable = picked || held || refusal === null
  const fixed = isFixed(choice)
  const Frame = tickable ? 'label' : 'div'
  return (
    <Frame
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-6 py-3 text-sm wrap-anywhere has-checked:bg-accent has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring sm:grid-cols-[9rem_minmax(0,1fr)_auto] ${tickable && !fixed && !readOnly && !locked ? 'cursor-pointer' : ''}`}
    >
      <span className="text-muted-foreground max-sm:col-span-full">{sessionTimes(choice)}</span>{' '}
      <span className="min-w-0">
        <span
          className={`block text-[15px] font-semibold ${tickable && !locked ? '' : 'text-muted-foreground'}`}
        >
          {title}
        </span>{' '}
        {room ? <span className="text-muted-foreground">{room}</span> : null}
        {placesLeft !== null && !held ? (
          <>
            {room ? <span className="text-muted-foreground"> · </span> : null}
            <span className="font-semibold text-warning">
              {m.sessions_places_left({ count: placesLeft })}
            </span>
          </>
        ) : null}{' '}
        {tickable && state ? (
          <span className="block font-semibold text-muted-foreground">{state}</span>
        ) : null}{' '}
        {tickable && rivals.length ? (
          <span className="block font-semibold text-warning">
            {m.sessions_same_time({ titles: titlesOf(rivals) })}
          </span>
        ) : refusal === null && !picked && options.length ? (
          <span className="block font-semibold text-warning">
            {m.sessions_choose_one({ titles: titlesOf(options) })}
          </span>
        ) : null}
      </span>{' '}
      {tickable ? (
        <span className="relative size-6">
          <input
            type="checkbox"
            checked={picked}
            disabled={readOnly || fixed || locked}
            aria-disabled={pending || undefined}
            onChange={() => {
              if (!pending) onToggle()
            }}
            className="peer size-6 cursor-[inherit] appearance-none rounded-full border-[1.5px] border-input outline-none disabled:not-checked:opacity-40 checked:border-primary checked:bg-primary"
          />
          <Check
            aria-hidden
            strokeWidth={3}
            className="pointer-events-none absolute inset-0 m-auto hidden size-4 text-primary-foreground peer-checked:block"
          />
        </span>
      ) : (
        <span className="text-xs font-bold text-muted-foreground">{state}</span>
      )}
    </Frame>
  )
}
