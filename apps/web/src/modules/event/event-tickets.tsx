import { useMutation, useQueryClient } from '@tanstack/react-query'
import { clearedAnswers, type TicketAnswer } from '@venuta/core/rules'
import { QrCode } from 'lucide-react'
import { useId, useState } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { ReloadAlert } from '#/components/reload-alert'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { byHeadedDay, sessionTimes } from '#/modules/event/agenda-days'
import { type AskedQuestion, answerTexts, toAnswers, toDrafts } from '#/modules/event/answer-fields'
import { invalidateRegistration, ticketsQuery } from '#/modules/event/event.queries'
import { TicketSwatch } from '#/modules/event/ticket'
import { invalidAttendeeFields, TicketFields } from '#/modules/event/ticket-attendees'
import { admissionText } from '#/modules/event/ticket-date'
import { ChangeSessions } from '#/modules/event/ticket-sessions'
import { formatDay } from '#/modules/event/wall-clock'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** The signed-in Person's tickets for one Event, as My tickets gets them. */
export type TicketsPage = Awaited<ReturnType<typeof client.event.getTickets>>

export type YourTicket = TicketsPage['tickets'][number]

/**
 * The viewer's tickets for one Event, a row each, with which of its questions each leaves blank.
 * Until details close, the Buyer changes the Attendee and answers of an unclaimed one, and an
 * attendee the answers of their own; then both only read them. Either cancels a free one until the
 * Event ends. A checked-in one is locked. Pressing one of `withCode` shows its QR code. `atDoor` is
 * whether the Event has codes at all, for the ones only their holder can show.
 */
export function EventTickets({
  tickets,
  event,
  code,
  orderId,
  canEdit,
  atDoor,
  withCode,
  shown,
  onShow,
}: {
  tickets: YourTicket[]
  /** Undefined until it loads, when there are no `tickets` either. */
  event: TicketsPage['event'] | undefined
  code: string
  orderId: string | undefined
  canEdit: boolean
  atDoor: boolean
  withCode: YourTicket[]
  /** The ticket whose QR code shows now. */
  shown: YourTicket | null
  onShow: (ticket: YourTicket) => void
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const [resaved, setResaved] = useState<string | null>(null)
  // A Reload remounts the form with the refetched ticket and its version.
  const [loads, setLoads] = useState(0)
  const questions = event?.questions ?? []
  const until = event && detailsUntil(event, tickets)
  return (
    <>
      {until ? <p className="text-sm text-muted-foreground">{until}</p> : null}
      <ol className="grid gap-2 text-sm">
        {tickets.map((ticket, index) => {
          const isEditing = canEdit && ticket.edit !== null && editing === ticket.id
          const admission = event && admissionText(ticket.admits, event)
          const text = (
            <>
              <TicketSwatch look={ticket.look} faded={ticket.cancelled} />
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className="block text-[15px] font-semibold">{holderOf(ticket, tickets)}</span>{' '}
                <span className="block text-muted-foreground">
                  {ticket.number === null ? null : (
                    <>
                      <span>{m.registration_ticket_number({ ticket: ticket.number })}</span>
                      {' · '}
                    </>
                  )}
                  <span>{ticket.ticketType}</span>
                  {admission ? (
                    <>
                      {' · '}
                      <span>{admission}</span>
                    </>
                  ) : null}
                  {!ticket.own && ticket.attendeeName !== null ? (
                    <>
                      {' · '}
                      <span>
                        {ticket.claimed ? m.attendees_claimed() : m.attendees_unclaimed()}
                      </span>
                    </>
                  ) : null}
                </span>{' '}
                {ticket.cancelled ? (
                  <span className="block font-medium">{m.registration_ticket_cancelled()}</span>
                ) : ticket.checkedIn ? (
                  <span className="block text-muted-foreground">
                    {m.registration_ticket_checked_in()}
                  </span>
                ) : null}{' '}
                {atDoor && !ticket.cancelled && !ticket.own && ticket.claimed ? (
                  <span className="block text-muted-foreground">
                    {m.my_tickets_holder_has_code({ name: holderOf(ticket, tickets) })}
                  </span>
                ) : null}{' '}
                {canEdit && ticket.edit ? (
                  <Unanswered questions={questions} answers={ticket.edit.answers} />
                ) : null}
              </span>
            </>
          )
          return (
            <li key={ticket.id}>
              {ticket.orderNumber !== null && tickets[index - 1]?.orderId !== ticket.orderId ? (
                <p className="pt-2 pb-1 font-semibold">
                  {m.registration_order_invoice({ number: ticket.orderNumber })}
                </p>
              ) : null}
              <div
                className={`rounded-md border ${shown === ticket ? 'border-primary bg-accent' : 'bg-card'}`}
              >
                <div className="flex flex-wrap items-center gap-x-2">
                  {withCode.includes(ticket) ? (
                    <button
                      type="button"
                      aria-pressed={shown === ticket}
                      onClick={() => onShow(ticket)}
                      className="flex min-w-48 flex-1 cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-left"
                    >
                      {text}
                      <QrCode aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                      <span className="sr-only">{m.my_tickets_show_code()}</span>
                    </button>
                  ) : (
                    <div className="flex min-w-48 flex-1 items-center gap-3 px-3 py-2.5">
                      {text}
                    </div>
                  )}
                  {isEditing || !canEdit ? null : (
                    <div className="ml-auto flex gap-2 not-empty:px-3 not-empty:py-2.5 sm:not-empty:pl-0">
                      {ticket.edit ? (
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={m.registration_ticket_edit_label({ type: ticket.ticketType })}
                          onClick={() => setEditing(ticket.id)}
                        >
                          {m.registration_ticket_edit()}
                        </Button>
                      ) : null}
                      {!ticket.cancelled && ticket.priceCents === 0 && !ticket.checkedIn ? (
                        <CancelTicket
                          code={code}
                          ticket={ticket}
                          holder={holderOf(ticket, tickets)}
                        />
                      ) : null}
                    </div>
                  )}
                </div>
                {event && (ticket.sessions.length || (canEdit && ticket.changesSessions)) ? (
                  <div className="flex items-start justify-between gap-3 border-t px-3 py-2.5">
                    {ticket.sessions.length ? (
                      <TicketSessions
                        event={event}
                        ticket={ticket}
                        open={tickets.length === 1 || resaved === ticket.id}
                      />
                    ) : (
                      <p className="self-center text-muted-foreground">
                        {m.sessions_none_chosen()}
                      </p>
                    )}
                    {/* A save raises the version the open details form would send. */}
                    {canEdit && ticket.changesSessions && !isEditing ? (
                      <ChangeSessions
                        code={code}
                        event={event}
                        ticket={ticket}
                        holder={holderOf(ticket, tickets)}
                        onSaved={() => setResaved(ticket.id)}
                      />
                    ) : null}
                  </div>
                ) : null}
                {ticket.closed ? (
                  <ClosedDetails questions={questions} ticket={ticket} closed={ticket.closed} />
                ) : null}
                {isEditing && ticket.edit ? (
                  <div className="border-t px-3 py-2">
                    <DetailsForm
                      key={loads}
                      code={code}
                      orderId={orderId}
                      questions={questions}
                      ticket={ticket}
                      edit={ticket.edit}
                      onReload={() => setLoads(loads + 1)}
                      onClose={() => setEditing(null)}
                    />
                  </div>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>
    </>
  )
}

function TicketSessions({
  event,
  ticket: { sessions },
  open,
}: {
  event: TicketsPage['event']
  ticket: YourTicket
  open: boolean
}) {
  return (
    <details open={open} className="min-w-0 flex-1 wrap-anywhere">
      <summary className="w-fit cursor-pointer font-semibold">
        {m.sessions_count({ count: sessions.length })}
      </summary>
      {byHeadedDay(event, sessions).map(({ day, heading, sessions }) => (
        <div key={day} className="pt-2">
          {heading ? <h4 className="font-semibold">{heading}</h4> : null}
          <ul className="grid gap-1.5 pt-1">
            {sessions.map((session) => (
              <li key={session.id} className="grid gap-x-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
                <span className="text-muted-foreground">{sessionTimes(session)}</span>{' '}
                <span>
                  <span className="font-medium">{session.title}</span>
                  {session.room ? (
                    <span className="text-muted-foreground"> · {session.room}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  )
}

function detailsUntil({ detailsLastDay }: TicketsPage['event'], tickets: YourTicket[]) {
  const day = detailsLastDay && formatDay(detailsLastDay, 'long')
  if (tickets.some(({ edit }) => edit))
    return day ? m.registration_details_until({ day }) : m.registration_details_until_end()
  if (tickets.some(({ closed }) => closed))
    return day ? m.registration_details_closed({ day }) : m.registration_details_closed_end()
  return null
}

function ClosedDetails({
  questions,
  ticket,
  closed: { email, answers },
}: {
  questions: AskedQuestion[]
  ticket: YourTicket
  closed: NonNullable<YourTicket['closed']>
}) {
  const details = [
    ...(ticket.attendeeName === null
      ? []
      : [{ id: 'name', label: m.attendees_name(), value: ticket.attendeeName }]),
    ...(email === null ? [] : [{ id: 'email', label: m.attendees_email(), value: email }]),
    ...questions.map((question) => ({
      id: question.id,
      label: question.label,
      value: answerTexts(question, answers).join(', ') || m.attendees_answers_none(),
    })),
  ]
  if (!details.length) return null
  return (
    <dl className="grid gap-x-6 gap-y-2 border-t px-3 py-2.5 wrap-anywhere sm:grid-cols-2">
      {details.map(({ id, label, value }) => (
        <div key={id} className="min-w-0">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Whose the ticket is, one of `tickets`. The viewer's own say their names when those differ. */
export function holderOf(ticket: YourTicket, tickets: YourTicket[]) {
  const name = ticket.attendeeName
  if (!ticket.own) return name ?? m.attendees_unnamed()
  return name !== null && tickets.some((other) => other.own && other.attendeeName !== name)
    ? m.registration_yours_named({ name })
    : m.registration_yours()
}

/** Cancels one free ticket once the viewer confirms, saying who will be emailed. */
function CancelTicket({
  code,
  ticket,
  holder,
}: {
  code: string
  ticket: YourTicket
  holder: string
}) {
  const queryClient = useQueryClient()
  const cancel = useMutation(
    orpc.event.cancelRegistration.mutationOptions({
      // On failure too: the page may be out of date, e.g. an organizer already cancelled it.
      onSettled: () => invalidateRegistration(queryClient, code),
    }),
  )
  return (
    <ConfirmCancel
      trigger={
        <Button
          variant="outline"
          size="sm"
          aria-label={m.registration_ticket_cancel_label({ type: ticket.ticketType, holder })}
        >
          {m.registration_ticket_cancel()}
        </Button>
      }
      title={m.registration_ticket_cancel_title({ type: ticket.ticketType })}
      description={[
        ...(ticket.own ? [holder] : []),
        ...(!ticket.own && ticket.attendeeName
          ? [m.registration_ticket_cancel_email({ name: ticket.attendeeName })]
          : []),
        m.registration_ticket_cancel_final(),
      ]}
      keepLabel={m.registration_ticket_cancel_keep()}
      confirmLabel={m.registration_ticket_cancel_confirm()}
      pendingLabel={m.registration_cancelling()}
      mutation={cancel}
      onConfirm={(close) =>
        cancel.mutate({ code, registrationId: ticket.id }, { onSuccess: close })
      }
    />
  )
}

function Unanswered({
  questions,
  answers,
}: {
  questions: AskedQuestion[]
  answers: TicketAnswer[]
}) {
  const blank = questions.filter(({ id }) => !answers.some(({ questionId }) => questionId === id))
  const labels = (required: boolean) =>
    blank
      .filter((question) => question.required === required)
      .map(({ label }) => label)
      .join(', ')
  const needed = labels(true)
  const optional = labels(false)
  return (
    <>
      {needed ? (
        <span className="block font-medium text-warning">
          {m.registration_ticket_needed({ questions: needed })}
        </span>
      ) : null}{' '}
      {optional ? (
        <span className="block text-muted-foreground">
          {m.registration_ticket_can_add({ questions: optional })}
        </span>
      ) : null}
    </>
  )
}

/** Changes a ticket's answers and, while it is unclaimed, its Attendee, from the version it opened with. */
function DetailsForm({
  code,
  orderId,
  questions,
  ticket,
  edit,
  onReload,
  onClose,
}: {
  code: string
  orderId: string | undefined
  questions: AskedQuestion[]
  ticket: YourTicket
  edit: NonNullable<YourTicket['edit']>
  onReload: () => void
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const id = useId()
  // A background refetch must not change the version this edit started from (ADR 0005).
  const [{ version, answers: before }] = useState(edit)
  const [attendee, setAttendee] = useState(
    ticket.own ? null : { name: ticket.attendeeName ?? '', email: edit.email ?? '' },
  )
  const [drafts, setDrafts] = useState(() => toDrafts(edit.answers))
  const [checked, setChecked] = useState(false)
  const fieldId = (field: string) => `${id}-${field}`
  const save = useMutation(
    orpc.event.editTicket.mutationOptions({
      onSuccess: async () => {
        await invalidateRegistration(queryClient, code)
        onClose()
      },
      // The questions here are out of date, so the message waits for the current ones.
      onError: (refused) =>
        isCode(refused, 'ANSWERS_OUTDATED') || isCode(refused, 'ANSWER_REQUIRED')
          ? invalidateRegistration(queryClient, code)
          : undefined,
    }),
  )
  const conflict = isCode(save.error, 'REGISTRATION_CONFLICT')
  const error = conflict ? null : errorMessage(save.error)
  const answers = toAnswers(questions, drafts)
  const nameLater =
    questions.length > 0 &&
    edit.email === null &&
    !!attendee &&
    !attendee.name.trim() &&
    !attendee.email.trim()
  const named = nameLater ? null : attendee
  const problems = [
    ...(named ? invalidAttendeeFields(named) : []),
    ...clearedAnswers(questions, before, answers).map((question) => question.id),
  ]
  return (
    <form
      noValidate
      className="grid gap-2 py-2"
      onSubmit={(submit) => {
        submit.preventDefault()
        if (save.isPending || conflict) return
        setChecked(true)
        const [problem] = problems
        if (problem) {
          document.getElementById(fieldId(problem))?.focus()
          return
        }
        save.mutate({
          code,
          registrationId: ticket.id,
          version,
          answers,
          ...(named ? { attendee: named } : {}),
        })
      }}
    >
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <TicketFields
          attendee={attendee}
          questions={questions}
          drafts={drafts}
          problems={checked ? problems : []}
          mustAnswer={clearedAnswers(questions, before, [])}
          nameLater={nameLater}
          pending={save.isPending}
          fieldId={fieldId}
          onChange={setAttendee}
          onAnswer={(questionId, draft) => setDrafts({ ...drafts, [questionId]: draft })}
        />
        {attendee ? (
          <p className="text-muted-foreground sm:col-span-2">{m.registration_ticket_edit_hint()}</p>
        ) : null}
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>
            <span className="wrap-anywhere">{error}</span>
          </AlertDescription>
        </Alert>
      ) : null}
      {conflict ? (
        <ReloadAlert
          message={m.registration_conflict()}
          onReload={async () => {
            await queryClient.fetchQuery({ ...ticketsQuery(code, orderId), staleTime: 0 })
            onReload()
          }}
        />
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" pending={conflict} working={save.isPending}>
          {save.isPending ? m.registration_ticket_saving() : m.registration_ticket_save()}
        </Button>
        <Button type="button" variant="ghost" size="sm" pending={save.isPending} onClick={onClose}>
          {m.registration_ticket_edit_cancel()}
        </Button>
      </div>
    </form>
  )
}
