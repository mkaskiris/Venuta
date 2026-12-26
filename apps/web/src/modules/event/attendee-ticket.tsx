import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Attendee } from '@venuta/core'
import { ticketAttendee } from '@venuta/core/rules'
import { type ComponentProps, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ReloadAlert } from '#/components/reload-alert'
import { TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { AnswerField, answerTexts, toAnswers, toDrafts } from '#/modules/event/answer-fields'
import { attendeeName } from '#/modules/event/attendee-status'
import {
  invalidateRegistration,
  questionsQuery,
  refreshSeats,
  ticketDetailsQuery,
} from '#/modules/event/event.queries'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

type TicketDetails = Awaited<ReturnType<typeof client.event.ticketDetails>>

function useCorrection(orgSlug: string, code: string, registrationId: string) {
  const queryClient = useQueryClient()
  const { queryKey: details } = ticketDetailsQuery(orgSlug, code, registrationId)
  const { queryKey: questions } = questionsQuery(orgSlug, code)
  return useMutation(
    orpc.event.correctTicket.mutationOptions({
      // Awaited, so an outdated answer's refusal shows together with the current questions.
      onError: () => queryClient.invalidateQueries({ queryKey: details }),
      onSettled: () =>
        Promise.all([
          refreshSeats(queryClient, orgSlug, code),
          invalidateRegistration(queryClient, code),
          queryClient.invalidateQueries({ queryKey: questions }),
        ]),
    }),
  )
}

type OpenedTicket = {
  orgSlug: string
  code: string
  attendee: Attendee
  canEdit: boolean
  editing: boolean
  onClose: () => void
}

/** A ticket's details, which `canEdit` can correct; `editing` opens at the form. Key it by opening, so each starts afresh. */
export function AttendeeTicket({
  open,
  onCloseAutoFocus,
  ...opened
}: OpenedTicket & { open: boolean } & Pick<
    ComponentProps<typeof DialogContent>,
    'onCloseAutoFocus'
  >) {
  const { orgSlug, code, attendee, onClose } = opened
  const save = useCorrection(orgSlug, code, attendee.id)
  return (
    <Dialog open={open} onOpenChange={() => !save.isPending && onClose()}>
      <DialogContent
        pending={save.isPending}
        className="max-h-[95dvh] overflow-y-auto"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <Loaded {...opened} save={save} />
      </DialogContent>
    </Dialog>
  )
}

/** Reads the ticket only inside the open dialog, so closing drops its answers and each opening reads it again. */
function Loaded({
  orgSlug,
  code,
  attendee,
  canEdit,
  editing,
  onClose,
  save,
}: OpenedTicket & { save: ReturnType<typeof useCorrection> }) {
  const queryClient = useQueryClient()
  const query = ticketDetailsQuery(orgSlug, code, attendee.id)
  const { data: ticket, isError } = useQuery(query)
  // A Reload remounts the details with the latest ticket and its version.
  const [view, setView] = useState({ editing, loads: 0 })
  return (
    <>
      <DialogHeader>
        <DialogTitle>{attendeeName(ticket ?? attendee)}</DialogTitle>
        <DialogDescription>{m.attendees_details_description()}</DialogDescription>
      </DialogHeader>
      {ticket ? (
        <Details
          key={view.loads}
          orgSlug={orgSlug}
          code={code}
          registrationId={attendee.id}
          ticket={ticket}
          canEdit={canEdit}
          startEditing={view.editing}
          save={save}
          onReload={async () => {
            await queryClient.fetchQuery({ ...query, staleTime: 0 })
            save.reset()
            setView({ editing: true, loads: view.loads + 1 })
          }}
          onSaved={onClose}
        />
      ) : isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : (
        <p className="text-sm text-muted-foreground">{m.load_more_loading()}</p>
      )}
    </>
  )
}

function Details({
  ticket,
  canEdit,
  startEditing,
  ...form
}: { canEdit: boolean; startEditing: boolean } & ComponentProps<typeof CorrectionForm>) {
  const { status, checkedIn } = ticket
  const editable = canEdit && status === 'active' && !checkedIn
  // Not derived: a Check-in elsewhere must not take away the form with what was typed.
  const [editing, setEditing] = useState(startEditing && editable)
  const content = useRef<HTMLDivElement>(null)
  if (editing)
    return (
      <div ref={content}>
        <CorrectionForm ticket={ticket} {...form} />
      </div>
    )
  const locked =
    status === 'cancelled'
      ? m.registration_ticket_cancelled()
      : checkedIn
        ? m.attendees_details_locked()
        : null
  return (
    <div ref={content} className="min-w-0 space-y-4 text-sm wrap-anywhere">
      {locked ? <p className="font-medium">{locked}</p> : null}
      <Answers ticket={ticket} />
      {editable ? (
        <Button
          variant="outline"
          onClick={() => {
            // The form takes the place of this button, and with it the focus.
            flushSync(() => setEditing(true))
            content.current?.querySelector<HTMLElement>('input, select')?.focus()
          }}
        >
          {m.attendees_edit_details()}
        </Button>
      ) : null}
    </div>
  )
}

function Answers({ ticket: { questions, answers } }: { ticket: TicketDetails }) {
  if (!questions.length) return null
  return (
    <dl className="space-y-3">
      {questions.map((question) => {
        const texts = answerTexts(question, answers)
        return (
          <div key={question.id}>
            <dt className="text-muted-foreground">{question.label}</dt>
            {texts.length ? (
              <dd className="whitespace-pre-line">{texts.join('\n')}</dd>
            ) : (
              <dd className="text-muted-foreground italic">{m.attendees_answers_none()}</dd>
            )}
          </div>
        )
      })}
    </dl>
  )
}

function CorrectionForm({
  orgSlug,
  code,
  registrationId,
  ticket,
  save,
  onReload,
  onSaved,
}: {
  orgSlug: string
  code: string
  registrationId: string
  ticket: TicketDetails
  save: ReturnType<typeof useCorrection>
  onReload: () => Promise<void>
  onSaved: () => void
}) {
  const id = useId()
  // A background refetch must not change the version this edit started from (ADR 0005).
  const [version] = useState(ticket.version)
  const [name, setName] = useState(ticket.name)
  const [drafts, setDrafts] = useState(() => toDrafts(ticket.answers))
  const [checked, setChecked] = useState(false)
  const nameInvalid = name !== null && !ticketAttendee.shape.name.safeParse(name).success
  const conflict = isCode(save.error, 'REGISTRATION_CONFLICT')
  const error = conflict ? null : errorMessage(save.error)
  const { email, questions } = ticket

  return (
    <form
      noValidate
      className="grid gap-4 text-sm"
      onSubmit={(submit) => {
        submit.preventDefault()
        if (save.isPending || conflict) return
        setChecked(true)
        if (nameInvalid) {
          document.getElementById(`${id}-name`)?.focus()
          return
        }
        save.mutate(
          {
            orgSlug,
            code,
            registrationId,
            version,
            answers: toAnswers(questions, drafts),
            ...(name === null ? {} : { name }),
          },
          { onSuccess: onSaved },
        )
      }}
    >
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        {name === null ? null : (
          <TextField
            name={`${id}-name`}
            label={m.attendees_name()}
            error={checked && nameInvalid ? m.profile_name_invalid() : null}
            required
            maxLength={100}
            autoComplete="off"
            readOnly={save.isPending}
            value={name}
            onChange={(change) => setName(change.target.value)}
          />
        )}
        {email === null ? null : (
          <dl className="min-w-0 space-y-1.5 wrap-anywhere">
            <dt className="leading-tight font-semibold">{m.attendees_email()}</dt>
            <dd>{email}</dd>
          </dl>
        )}
        {questions.map((question) => (
          <AnswerField
            key={question.id}
            id={`${id}-${question.id}`}
            question={question}
            draft={drafts[question.id]}
            required={false}
            missing={false}
            pending={save.isPending}
            onChange={(draft) => setDrafts({ ...drafts, [question.id]: draft })}
          />
        ))}
      </div>
      <p className="text-muted-foreground">{m.attendees_edit_details_hint()}</p>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {conflict ? <ReloadAlert message={m.registration_conflict()} onReload={onReload} /> : null}
      <div className="flex gap-2">
        <Button type="submit" pending={conflict} working={save.isPending}>
          {save.isPending ? m.registration_ticket_saving() : m.registration_ticket_save()}
        </Button>
        <DialogClose asChild>
          <Button variant="ghost" pending={save.isPending}>
            {m.registration_ticket_edit_cancel()}
          </Button>
        </DialogClose>
      </div>
    </form>
  )
}
