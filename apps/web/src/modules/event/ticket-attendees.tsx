import { type TicketAttendee, type TicketLook, ticketAttendee } from '@venuta/core/rules'
import { useEffect, useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { TicketSwatch } from '#/modules/event/ticket'
import { m } from '#/paraglide/messages'

/** One ticket of the Order being made, and its Attendee as typed so far. */
export type NamedTicket = {
  key: string
  type: string
  look: TicketLook
  attendee: TicketAttendee
}

const attendeeFields = ['name', 'email'] as const

type AttendeeField = (typeof attendeeFields)[number]

function unfinishedFields(attendee: TicketAttendee) {
  return attendeeFields.filter(
    (field) => !ticketAttendee.shape[field].safeParse(attendee[field]).success,
  )
}

/** Which of `tickets` is open in `TicketAttendees`, and whether their problems show yet. */
export function useTicketAttendees(tickets: NamedTicket[]) {
  const id = useId()
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)
  const fieldId = (key: string, field: AttendeeField) => `${id}-${key}-${field}`

  function openAt(key: string, field: AttendeeField) {
    // The field exists only once its ticket is open.
    flushSync(() => setOpenKey(key))
    document.getElementById(fieldId(key, field))?.focus()
  }

  return {
    open: setOpenKey,
    /** Whether every ticket is ready; if not, goes to the first problem. */
    check() {
      for (const { key, attendee } of tickets) {
        const [field] = unfinishedFields(attendee)
        if (field) {
          setChecked(true)
          openAt(key, field)
          return false
        }
      }
      return true
    },
    /** Hides problems until the next `check`. */
    uncheck: () => setChecked(false),
    form: {
      tickets,
      checked,
      openTicket: tickets.find(({ key }) => key === openKey) ?? tickets[0],
      fieldId,
      onOpen: setOpenKey,
      onNext: (key: string) => openAt(key, 'name'),
    },
  }
}

/**
 * Asks for each ticket's Attendee: a row per ticket with one open at a time, or only the fields
 * when there is one ticket. `refusal` is the server's answer about one of them.
 */
export function TicketAttendees({
  form: { tickets, checked, openTicket, fieldId, onOpen, onNext },
  refusal,
  disabled,
  onChange,
}: {
  form: ReturnType<typeof useTicketAttendees>['form']
  refusal: { key: string; message: string } | null
  disabled: boolean
  onChange: (key: string, attendee: TicketAttendee) => void
}) {
  const single = tickets.length === 1

  function fields({ key, type, attendee }: NamedTicket, index: number) {
    const problems = checked ? unfinishedFields(attendee) : []
    return (
      <fieldset disabled={disabled} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <legend className={single ? 'pb-3 text-sm font-semibold wrap-anywhere' : 'sr-only'}>
          {m.registration_ticket_heading({ ticket: index + 1, type })}
        </legend>
        <TextField
          name={fieldId(key, 'name')}
          label={m.attendees_name()}
          error={problems.includes('name') ? m.profile_name_invalid() : null}
          required
          maxLength={100}
          autoComplete="off"
          value={attendee.name}
          onChange={(change) => onChange(key, { ...attendee, name: change.target.value })}
        />
        <TextField
          name={fieldId(key, 'email')}
          label={m.attendees_email()}
          error={problems.includes('email') ? m.auth_invalid_email() : null}
          required
          type="email"
          maxLength={254}
          autoComplete="off"
          value={attendee.email}
          onChange={(change) => onChange(key, { ...attendee, email: change.target.value })}
        />
      </fieldset>
    )
  }

  const refusalOf = ({ key }: NamedTicket) =>
    refusal?.key === key ? (
      <Refusal message={refusal.message} fieldId={fieldId(key, 'email')} />
    ) : null

  if (single) {
    return tickets.map((ticket, index) => (
      <div key={ticket.key} className="grid gap-3 border-t pt-3">
        {refusalOf(ticket)}
        {fields(ticket, index)}
      </div>
    ))
  }

  return (
    <ul className="-mx-6 divide-y border-y">
      {tickets.map((ticket, index) => {
        const { key, type, look, attendee } = ticket
        const open = ticket === openTicket
        const next = tickets[index + 1]
        const left = unfinishedFields(attendee).length
        return (
          <li key={key}>
            <button
              type="button"
              aria-expanded={open}
              // One row is always open, so pressing the open one does nothing.
              aria-disabled={open}
              onClick={() => onOpen(key)}
              className="flex w-full items-center gap-3 px-6 py-3.5 text-left text-sm focus-visible:-outline-offset-2"
            >
              <TicketSwatch look={look} />
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className="block text-[15px] font-semibold">
                  {attendee.name.trim() || m.registration_ticket_number({ ticket: index + 1 })}
                </span>{' '}
                <span className="block text-muted-foreground">{type}</span>
              </span>{' '}
              {refusal?.key === key ? null : (
                <span
                  className={`shrink-0 ${checked && left ? 'text-destructive' : 'text-muted-foreground'}`}
                >
                  {left
                    ? m.registration_ticket_left({ count: left })
                    : m.registration_ticket_ready()}
                </span>
              )}
            </button>
            {refusal?.key === key || open ? (
              <div className="grid gap-4 px-6 pt-1 pb-5">
                {refusalOf(ticket)}
                {open ? fields(ticket, index) : null}
                {open && next ? (
                  <div>
                    <Button type="button" variant="outline" onClick={() => onNext(next.key)}>
                      {m.registration_ticket_next()}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

function Refusal({ message, fieldId }: { message: string; fieldId: string }) {
  // The answer comes back to a form whose fields were disabled, so nothing in it has focus.
  useEffect(() => document.getElementById(fieldId)?.focus(), [fieldId])
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <span className="wrap-anywhere">{message}</span>
      </AlertDescription>
    </Alert>
  )
}
