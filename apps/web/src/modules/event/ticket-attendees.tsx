import {
  missingAnswers,
  type TicketAttendee,
  type TicketLook,
  ticketAttendee,
} from '@venuta/core/rules'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { EmailField } from '#/components/email-field'
import { TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  type AnswerDraft,
  type AnswerDrafts,
  AnswerField,
  type AskedQuestion,
  toAnswers,
} from '#/modules/event/answer-fields'
import { TicketSwatch } from '#/modules/event/ticket'
import { m } from '#/paraglide/messages'

/** One ticket of the Order being made, with its Attendee and answers as filled in so far. */
export type OrderedTicket = {
  key: string
  ticketTypeId: string
  type: string
  look: TicketLook
  /** Whether it is the Buyer's own. */
  own: boolean
  /** Null on an Event without named tickets. */
  attendee: TicketAttendee | null
  questions: AskedQuestion[]
  drafts: AnswerDrafts
}

/** The ready-made Company question, unless the organizer turned it into one with choices. */
export const companyOf = (questions: AskedQuestion[]) =>
  questions.find(({ preset, type }) => preset === 'company' && type === 'short_text')

const attendeeFields = ['name', 'email'] as const

/** Every field of the ticket in order: its Attendee's, then a question's by its id. */
const fieldsOf = ({ attendee, questions }: OrderedTicket): string[] => [
  ...(attendee ? attendeeFields : []),
  ...questions.map(({ id }) => id),
]

export function invalidAttendeeFields(attendee: TicketAttendee) {
  return attendeeFields.filter(
    (field) => !ticketAttendee.shape[field].safeParse(attendee[field]).success,
  )
}

function unfinishedFields({ attendee, questions, drafts }: OrderedTicket): string[] {
  return [
    ...(attendee ? invalidAttendeeFields(attendee) : []),
    ...missingAnswers(questions, toAnswers(questions, drafts)).map(({ id }) => id),
  ]
}

/**
 * Which of `tickets` is open in `TicketAttendees`, and the problems it shows on them. Calls `onOpen`
 * with each ticket it opens.
 */
export function useTicketAttendees(
  tickets: OrderedTicket[],
  onOpen: (ticket: OrderedTicket) => void,
) {
  const id = useId()
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)
  const [refused, setRefused] = useState<{ key: string; field: string } | null>(null)
  const fieldId = (key: string, field: string) => `${id}-${key}-${field}`

  function open(ticket: OrderedTicket) {
    setOpenKey(ticket.key)
    onOpen(ticket)
  }

  function openAt(ticket: OrderedTicket, field: string | undefined) {
    // The field exists only once its ticket is open.
    flushSync(() => open(ticket))
    if (field) document.getElementById(fieldId(ticket.key, field))?.focus()
  }

  return {
    tickets,
    checked,
    openTicket: tickets.find(({ key }) => key === openKey) ?? tickets[0],
    refusedTicket: tickets.find(({ key }) => key === refused?.key),
    refusedField: refused?.field,
    fieldId,
    open,
    next: (ticket: OrderedTicket) => openAt(ticket, fieldsOf(ticket)[0]),
    /** Whether every ticket is ready; if not, goes to the first problem. */
    check() {
      setRefused(null)
      for (const ticket of tickets) {
        const [field] = unfinishedFields(ticket)
        if (field) {
          setChecked(true)
          openAt(ticket, field)
          return false
        }
      }
      return true
    },
    /** Opens the ticket the server refused over its `field`. */
    refuse(ticket: OrderedTicket, field: string) {
      setRefused({ key: ticket.key, field })
      open(ticket)
    },
    /** Hides every problem until the next `check`. */
    reset() {
      setChecked(false)
      setRefused(null)
    },
  }
}

/**
 * One ticket's fields. `problems` names those to correct, `mustAnswer` the questions that can't stay
 * blank; `nameLater` lets the Attendee stay blank.
 */
export function TicketFields({
  attendee,
  questions,
  drafts,
  problems,
  mustAnswer,
  nameLater = false,
  below,
  pending,
  fieldId,
  onChange,
  onAnswer,
}: Pick<OrderedTicket, 'attendee' | 'questions' | 'drafts'> & {
  problems: string[]
  mustAnswer: AskedQuestion[]
  nameLater?: boolean
  below?: { questionId: string; content: ReactNode } | undefined
  pending: boolean
  fieldId: (field: string) => string
  onChange: (attendee: TicketAttendee) => void
  onAnswer: (questionId: string, draft: AnswerDraft) => void
}) {
  return (
    <>
      {attendee ? (
        <>
          <TextField
            name={fieldId('name')}
            label={m.attendees_name()}
            error={problems.includes('name') ? m.profile_name_invalid() : null}
            required={!nameLater}
            maxLength={100}
            autoComplete="off"
            readOnly={pending}
            value={attendee.name}
            onChange={(change) => onChange({ ...attendee, name: change.target.value })}
          />
          <EmailField
            name={fieldId('email')}
            label={m.attendees_email()}
            checked={problems.includes('email')}
            required={!nameLater}
            maxLength={254}
            autoComplete="off"
            readOnly={pending}
            value={attendee.email}
            onChange={(change) => onChange({ ...attendee, email: change.target.value })}
          />
        </>
      ) : null}
      {questions.map((question) => {
        const field = (
          <AnswerField
            key={question.id}
            id={fieldId(question.id)}
            question={question}
            draft={drafts[question.id]}
            required={mustAnswer.includes(question)}
            missing={problems.includes(question.id)}
            pending={pending}
            onChange={(draft) => onAnswer(question.id, draft)}
          />
        )
        if (question.id !== below?.questionId) return field
        return (
          <div key={question.id} className="grid min-w-0 content-start justify-items-start gap-2">
            <div className="w-full">{field}</div>
            {below.content}
          </div>
        )
      })}
    </>
  )
}

/**
 * Asks for each ticket's Attendee and answers: a row per ticket with one open at a time, or only the
 * fields when there is one ticket. `refusal` is what the server said about the refused one.
 */
export function TicketAttendees({
  form: { tickets, checked, openTicket, refusedTicket, refusedField, fieldId, open, next },
  refusal,
  pending,
  onChange,
  onAnswer,
}: {
  form: ReturnType<typeof useTicketAttendees>
  refusal: string | null
  pending: boolean
  onChange: (key: string, attendee: TicketAttendee) => void
  onAnswer: (key: string, questionId: string, draft: AnswerDraft) => void
}) {
  const single = tickets.length === 1
  const [first, ...others] = tickets

  function copyCompany(ticket: OrderedTicket) {
    const asked = ticket === first ? companyOf(ticket.questions) : undefined
    if (!asked || !others.some(({ questions }) => companyOf(questions))) return undefined
    const company = ticket.drafts[asked.id]?.text ?? ''
    return {
      questionId: asked.id,
      content: (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!company.trim()}
          pending={pending}
          onClick={() => {
            for (const { key, questions } of tickets) {
              if (companyOf(questions)) onAnswer(key, asked.id, { text: company, choiceIds: [] })
            }
          }}
        >
          {m.registration_company_for_all()}
        </Button>
      ),
    }
  }

  function fields(ticket: OrderedTicket, index: number) {
    const { key, ...ticketFields } = ticket
    const problems = checked ? unfinishedFields(ticket) : []
    return (
      <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2">
        <legend className={single ? 'pb-3 text-sm font-semibold wrap-anywhere' : 'sr-only'}>
          {m.registration_ticket_heading({ ticket: index + 1, type: ticket.type })}
        </legend>
        <TicketFields
          {...ticketFields}
          problems={problems}
          mustAnswer={ticket.questions.filter(({ required }) => required)}
          below={copyCompany(ticket)}
          pending={pending}
          fieldId={(field) => fieldId(key, field)}
          onChange={(attendee) => onChange(key, attendee)}
          onAnswer={(questionId, draft) => onAnswer(key, questionId, draft)}
        />
      </fieldset>
    )
  }

  const refusalOf = (ticket: OrderedTicket) =>
    refusal && ticket === refusedTicket ? (
      <Refusal
        message={refusal}
        // A question added meanwhile has its field only once the page has refetched.
        fieldId={
          refusedField && fieldsOf(ticket).includes(refusedField)
            ? fieldId(ticket.key, refusedField)
            : null
        }
      />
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
        const { key, type, look, attendee, own } = ticket
        const isOpen = ticket === openTicket
        const following = tickets[index + 1]
        const refused = refusalOf(ticket)
        const left = unfinishedFields(ticket).length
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
                  {attendee?.name.trim() ||
                    (own && !attendee
                      ? m.registration_yours()
                      : m.registration_ticket_number({ ticket: index + 1 }))}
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

function Refusal({ message, fieldId }: { message: string; fieldId: string | null }) {
  // The focus is on what sent the Order, or in another ticket's field.
  useEffect(() => {
    if (fieldId) document.getElementById(fieldId)?.focus()
  }, [fieldId])
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <span className="wrap-anywhere">{message}</span>
      </AlertDescription>
    </Alert>
  )
}
