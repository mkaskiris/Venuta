import type { Session } from '@venuta/core'
import { type Admission, canList, sessionDate } from '@venuta/core/rules'
import { useId } from 'react'
import { FieldError } from '#/components/text-field'
import { sessionTimes } from '#/modules/event/agenda-days'
import type { Event } from '#/modules/event/event.queries'
import { formatDay } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

/** The Sessions ticked stay when the scope changes, so that switching back finds them. */
export type CoversValue = { scope: 'any' | 'listed'; ids: string[] }

/**
 * Picks the Sessions a ticket covers, any or those ticked from `sessions`, undefined while they load.
 * With `fixed`, what it covers once sold, Sessions can only be added, or the list dropped.
 */
export function CoversField({
  name,
  error,
  event,
  sessions,
  value,
  fixed,
  onChange,
}: {
  name: string
  error: string | null
  event: Pick<Event, 'startsAt' | 'timeZone'>
  sessions: Session[] | undefined
  value: CoversValue
  fixed: CoversValue | null
  onChange: (value: CoversValue) => void
}) {
  const id = useId()
  const describedBy =
    [fixed && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  const choice = (scope: CoversValue['scope'], label: string) => (
    <label className="flex min-h-9 items-center gap-2.5 text-sm">
      <input
        type="radio"
        name={name}
        checked={value.scope === scope}
        disabled={fixed?.scope === 'any'}
        onChange={() => onChange({ ...value, scope })}
      />
      {label}
    </label>
  )
  return (
    <fieldset className="min-w-0" aria-describedby={describedBy}>
      <legend className="text-sm leading-tight font-semibold">
        {m.ticket_types_field_covers()}
      </legend>
      {choice('any', m.ticket_types_covers_any())}
      {choice('listed', m.ticket_types_covers_listed())}
      {value.scope === 'listed' && sessions ? (
        <div className="max-h-56 overflow-y-auto pl-7">
          {sessions.length ? null : (
            <p className="text-sm text-warning">{m.ticket_types_covers_none()}</p>
          )}
          {sessions.map((session) => (
            <label key={session.id} className="flex min-h-9 items-center gap-2.5 py-1 text-sm">
              <input
                type="checkbox"
                checked={value.ids.includes(session.id)}
                disabled={fixed?.ids.includes(session.id)}
                aria-invalid={error ? true : undefined}
                onChange={({ target }) =>
                  onChange({
                    ...value,
                    ids: target.checked
                      ? [...value.ids, session.id]
                      : value.ids.filter((each) => each !== session.id),
                  })
                }
              />
              <span className="min-w-0 wrap-anywhere">
                {session.title}{' '}
                <span className="block text-muted-foreground">
                  {formatDay(sessionDate(event, session.day), 'short')} · {sessionTimes(session)}
                </span>
              </span>
            </label>
          ))}
        </div>
      ) : null}
      {fixed ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {fixed.scope === 'any'
            ? m.ticket_types_covers_any_fixed_hint()
            : m.ticket_types_covers_listed_fixed_hint()}
        </p>
      ) : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </fieldset>
  )
}

/** The Sessions on its list that a ticket covers, in words; null when it covers any. */
export function CoversText({
  admits,
  event,
  sessions,
}: {
  admits: Admission
  event: Event
  sessions: Session[] | undefined
}) {
  const { listed } = admits
  if (!listed || !sessions) return null
  const covered = sessions.filter(
    (session) => listed.includes(session.id) && canList(admits, session, event),
  )
  if (!covered.length)
    return <p className="font-semibold text-warning">{m.ticket_types_covers_nothing()}</p>
  const titles = covered.map(({ title }) => title).join(', ')
  return <p>{m.ticket_types_covers_only({ titles })}</p>
}
