import { type TicketAttendee, type TicketLook, ticketAttendee } from '@venuta/core/rules'
import { useEffect, useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { EmailField } from '#/components/email-field'
import { TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { TicketSwatch } from '#/modules/event/ticket'
import { m } from '#/paraglide/messages'

/** One ticket of the Order being made, and its Attendee as typed so far. */
export type NamedTicket = {
  key: string
  ticketTypeId: string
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

/**
 * Which of `tickets` is open in `TicketAttendees`, and the problems it shows on them. Calls `onOpen`
 * with each ticket it opens.
 */
export function useTicketAttendees(tickets: NamedTicket[], onOpen: (ticket: NamedTicket) => void) {
  const id = useId()
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)
  const [refusedKey, setRefusedKey] = useState<string | null>(null)
  const fieldId = (key: string, field: AttendeeField) => `${id}-${key}-${field}`

  function open(ticket: NamedTicket) {
    setOpenKey(ticket.key)
    onOpen(ticket)
  }

  function openAt(ticket: NamedTicket, field: AttendeeField) {
    // The field exists only once its ticket is open.
    flushSync(() => open(ticket))
    document.getElementById(fieldId(ticket.key, field))?.focus()
  }

  return {
    tickets,
    checked,
    openTicket: tickets.find(({ key }) => key === openKey) ?? tickets[0],
    refusedTicket: tickets.find(({ key }) => key === refusedKey),
    fieldId,
    open,
    next: (ticket: NamedTicket) => openAt(ticket, 'name'),
    /** Whether every ticket is ready; if not, goes to the first problem. */
    check() {
      setRefusedKey(null)
      for (const ticket of tickets) {
        const [field] = unfinishedFields(ticket.attendee)
        if (field) {
          setChecked(true)
          openAt(ticket, field)
          return false
        }
      }
      return true
    },
    /** Opens the ticket the server refused. */
    refuse(ticket: NamedTicket) {
      setRefusedKey(ticket.key)
      open(ticket)
    },
    /** Hides every problem until the next `check`. */
    reset() {
      setChecked(false)
      setRefusedKey(null)
    },
  }
}

/**
 * Asks for each ticket's Attendee: a row per ticket with one open at a time, or only the fields
 * when there is one ticket. `refusal` is what the server said about the refused one.
 */
export function TicketAttendees({
  form: { tickets, checked, openTicket, refusedTicket, fieldId, open, next },
  refusal,
  pending,
  onChange,
}: {
  form: ReturnType<typeof useTicketAttendees>
  refusal: string | null
  /** The Order is being sent. */
  pending: boolean
  onChange: (key: string, attendee: TicketAttendee) => void
}) {
  const single = tickets.length === 1

  function fields({ key, type, attendee }: NamedTicket, index: number) {
    const problems = checked ? unfinishedFields(attendee) : []
    return (
      <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2">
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
          // `disabled` would drop the focus of whoever pressed Enter in it.
          readOnly={pending}
          value={attendee.name}
          onChange={(change) => onChange(key, { ...attendee, name: change.target.value })}
        />
        <EmailField
          name={fieldId(key, 'email')}
          label={m.attendees_email()}
          checked={checked}
          required
          maxLength={254}
          autoComplete="off"
          readOnly={pending}
          value={attendee.email}
          onChange={(change) => onChange(key, { ...attendee, email: change.target.value })}
        />
      </fieldset>
    )
  }

  const refusalOf = (ticket: NamedTicket) =>
    refusal && ticket === refusedTicket ? (
      <Refusal message={refusal} fieldId={fieldId(ticket.key, 'email')} />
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
        const isOpen = ticket === openTicket
        const following = tickets[index + 1]
        const refused = refusalOf(ticket)
        const left = unfinishedFields(attendee).length
        return (
          <li key={key}>
            <button
              type="button"
              aria-expanded={isOpen}
              // One row is always open, so pressing the open one does nothing.
              aria-disabled={isOpen}
              onClick={() => open(ticket)}
              className="flex w-full items-center gap-3 px-6 py-3.5 text-left text-sm focus-visible:-outline-offset-2"
            >
              <TicketSwatch look={look} />
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className="block text-[15px] font-semibold">
                  {attendee.name.trim() || m.registration_ticket_number({ ticket: index + 1 })}
                </span>{' '}
                <span className="block text-muted-foreground">{type}</span>
              </span>{' '}
              {refused ? null : (
                <span
                  className={`shrink-0 ${checked && left ? 'text-destructive' : 'text-muted-foreground'}`}
                >
                  {left
                    ? m.registration_ticket_left({ count: left })
                    : m.registration_ticket_ready()}
                </span>
              )}
            </button>
            {refused || isOpen ? (
              <div className="grid gap-4 px-6 pt-1 pb-5">
                {refused}
                {isOpen ? fields(ticket, index) : null}
                {isOpen && following ? (
                  <div>
                    <Button type="button" variant="outline" onClick={() => next(following)}>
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
  // The focus is on what sent the Order, or in another ticket's field.
  useEffect(() => document.getElementById(fieldId)?.focus(), [fieldId])
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <span className="wrap-anywhere">{message}</span>
      </AlertDescription>
    </Alert>
  )
}
