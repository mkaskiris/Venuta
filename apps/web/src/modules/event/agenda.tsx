import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { Session } from '@venuta/core'
import { type SessionInput, sessionInput, sessionLimits } from '@venuta/core/rules'
import { Plus } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { Field, TextAreaField, TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardRow,
  CardRows,
  CardTitle,
} from '#/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { fieldProps, textFieldProps } from '#/lib/form-field'
import { issuesByField } from '#/lib/form-issues'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { byDay, dayLabel, daysToChoose, sessionTimes } from '#/modules/event/agenda-days'
import {
  cacheEvent,
  cacheSessions,
  type Event,
  eventQuery,
  type Speaker,
  sessionsQuery,
  speakersQuery,
} from '#/modules/event/event.queries'
import { ConflictAlert, type EventWriter, isConflict } from '#/modules/event/event-writer'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

interface AgendaProps {
  orgSlug: string
  event: Event
}

/**
 * An Event's Sessions by day, and whether visitors see them. Owners and admins change both unless
 * `readOnly` says why not, which shows each description in the list instead.
 */
export function Agenda({
  writer,
  reloads,
  readOnly,
}: {
  writer: EventWriter
  reloads: number
  readOnly: string | null
}) {
  const { orgSlug, event } = writer
  const { data: latest } = useSuspenseQuery(sessionsQuery(orgSlug, event.shortCode))
  const { data: speakers } = useSuspenseQuery(speakersQuery(orgSlug, event.shortCode))
  // The list as it was when a Session's edit opened. A refetch that moves or drops its row
  // would close the dialog and lose what was typed.
  const [whileEditing, setWhileEditing] = useState<Session[] | null>(null)
  const sessions = whileEditing ?? latest
  const shownText = visibility(event, latest.length > 0)

  return (
    <section className="space-y-4">
      <Card size="compact">
        <CardHeader>
          <CardTitle as="h2">{m.agenda_title()}</CardTitle>
          {readOnly ? <CardDescription>{readOnly}</CardDescription> : null}
          {readOnly ? null : (
            <CardAction>
              <SessionDialog
                orgSlug={orgSlug}
                event={event}
                speakers={speakers}
                trigger={
                  <Button>
                    <Plus aria-hidden />
                    {m.agenda_add()}
                  </Button>
                }
              />
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {readOnly ? (
            <p>{shownText}</p>
          ) : (
            <AgendaVisibility key={reloads} {...writer} text={shownText} />
          )}
          {sessions.length ? null : <p className="text-muted-foreground">{m.agenda_none()}</p>}
        </CardContent>
      </Card>
      {byDay(sessions).map(({ day, sessions }) => (
        <Card key={day} size="compact">
          <CardHeader>
            <CardTitle as="h3">{dayLabel(event, day, 'long')}</CardTitle>
          </CardHeader>
          <CardRows>
            {sessions.map((session) => (
              <li key={session.id}>
                <CardRow className="flex-wrap wrap-anywhere">
                  <SessionSummary session={session} withDescription={readOnly !== null} />
                  {readOnly ? null : (
                    <div className="flex gap-2">
                      <SessionDialog
                        orgSlug={orgSlug}
                        event={event}
                        speakers={speakers}
                        session={session}
                        onOpenChange={(open) => setWhileEditing(open ? latest : null)}
                        trigger={
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={m.agenda_edit_named({ title: session.title })}
                          >
                            {m.agenda_edit()}
                          </Button>
                        }
                      />
                      <DeleteSession orgSlug={orgSlug} event={event} session={session} />
                    </div>
                  )}
                </CardRow>
              </li>
            ))}
          </CardRows>
        </Card>
      ))}
    </section>
  )
}

function visibility({ agendaPublishedAt, status }: Event, hasSessions: boolean) {
  if (!agendaPublishedAt) return m.agenda_hidden()
  if (!hasSessions) return m.agenda_shown_empty()
  return status === 'draft' ? m.agenda_shown_draft() : m.agenda_shown()
}

function AgendaVisibility({
  orgSlug,
  event,
  version,
  writing,
  onWritten,
  onReloaded,
  text,
}: EventWriter & { text: string }) {
  const queryClient = useQueryClient()
  const code = event.shortCode
  const change = useMutation(
    orpc.event.setAgendaShown.mutationOptions({
      onSuccess: (changed) => {
        onWritten(changed.version)
        cacheEvent(queryClient, orgSlug, changed)
      },
      onError: (error) => {
        // Refused for good, so the refetched Event swaps the section for the read-only view.
        if (isCode(error, 'EVENT_CANCELLED') || isCode(error, 'EVENT_ENDED')) {
          void queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey })
        }
      },
    }),
  )
  const shown = event.agendaPublishedAt !== null
  const error = errorMessage(change.error)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p>{text}</p>
        <Button
          variant="outline"
          disabled={writing}
          onClick={() => change.mutate({ orgSlug, code, version, shown: !shown })}
        >
          {shown ? m.agenda_hide() : m.agenda_show()}
        </Button>
      </div>
      {isConflict(change.error) ? (
        <ConflictAlert orgSlug={orgSlug} code={code} onReloaded={onReloaded} />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

function SessionSummary({
  session,
  withDescription,
}: {
  session: Session
  withDescription: boolean
}) {
  const where = [session.room, session.speakers.map(({ name }) => name).join(', ')]
  return (
    <div className="min-w-0 flex-1 basis-60">
      <p className="text-sm text-muted-foreground">{sessionTimes(session)}</p>
      <p className="font-semibold">{session.title}</p>
      {where.some(Boolean) ? (
        <p className="text-sm text-muted-foreground">{where.filter(Boolean).join(' · ')}</p>
      ) : null}
      {withDescription && session.description ? (
        <p className="mt-2 max-w-[60ch] text-sm whitespace-pre-line">{session.description}</p>
      ) : null}
    </div>
  )
}

/** Whether a write was refused because the Session changed, or was deleted, since the page loaded it. */
function isOutdated(error: unknown) {
  return isCode(error, 'SESSION_CONFLICT') || isCode(error, 'NOT_FOUND')
}

/** Offers the latest Session after an outdated write; `onReloaded` gets none when it was deleted. */
function OutdatedAlert({
  orgSlug,
  event,
  sessionId,
  onReloaded,
}: AgendaProps & { sessionId: string; onReloaded: (latest: Session | undefined) => void }) {
  const queryClient = useQueryClient()
  const reload = useMutation({
    mutationFn: async () => {
      const code = event.shortCode
      const sessions = await queryClient.fetchQuery({
        ...sessionsQuery(orgSlug, code),
        staleTime: 0,
      })
      // Read after the Sessions, so a Speaker they name and this lacks really was removed.
      await queryClient.fetchQuery({ ...speakersQuery(orgSlug, code), staleTime: 0 })
      return sessions
    },
    onSuccess: (sessions) => onReloaded(sessions.find(({ id }) => id === sessionId)),
  })
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <p>{reload.isError ? m.auth_something_wrong() : m.agenda_conflict()}</p>
        <Button variant="outline" disabled={reload.isPending} onClick={() => reload.mutate()}>
          {m.events_reload()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** Adds a Session, or edits `session`, in a dialog. */
function SessionDialog({
  orgSlug,
  event,
  speakers,
  session,
  trigger,
  onOpenChange,
}: AgendaProps & {
  speakers: Speaker[]
  session?: Session
  trigger: ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const show = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  // The copy the form edits. A background refetch mustn't replace what is being typed.
  const [loaded, setLoaded] = useState(session)
  const queryClient = useQueryClient()
  const code = event.shortCode
  const onSaved = (saved: Session) => {
    cacheSessions(queryClient, orgSlug, code, (cached) => [
      ...cached.filter(({ id }) => id !== saved.id),
      saved,
    ])
    show(false)
  }
  const onError = (error: unknown) => {
    // The form then marks which of the picked Speakers is gone.
    if (isCode(error, 'SPEAKER_NOT_ON_EVENT')) {
      void queryClient.invalidateQueries({ queryKey: speakersQuery(orgSlug, code).queryKey })
    }
  }
  const add = useMutation(orpc.event.addSession.mutationOptions({ onSuccess: onSaved, onError }))
  const update = useMutation(
    orpc.event.updateSession.mutationOptions({ onSuccess: onSaved, onError }),
  )
  const save = loaded ? update : add
  const outdated = loaded && isOutdated(update.error) ? loaded : null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (save.isPending) return
        save.reset()
        setLoaded(session)
        show(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="max-h-[95dvh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            {loaded ? m.agenda_edit_named({ title: loaded.title }) : m.agenda_add_title()}
          </DialogTitle>
        </DialogHeader>
        <SessionForm
          key={loaded?.version}
          event={event}
          speakers={speakers}
          session={loaded}
          pending={save.isPending}
          error={outdated ? null : errorMessage(save.error)}
          onSave={(input) => {
            if (loaded) {
              const { id: sessionId, version } = loaded
              update.mutate({ orgSlug, code, sessionId, version, session: input })
            } else add.mutate({ orgSlug, code, session: input })
          }}
        />
        {outdated ? (
          <OutdatedAlert
            orgSlug={orgSlug}
            event={event}
            sessionId={outdated.id}
            onReloaded={(latest) => {
              update.reset()
              if (latest) setLoaded(latest)
              else show(false)
            }}
          />
        ) : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={save.isPending}>
              {m.dialog_close()}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const invalidMessage = {
  title: m.agenda_title_invalid,
  day: m.agenda_day_invalid,
  startsAt: m.agenda_starts_at_invalid,
  endsAt: m.agenda_ends_at_invalid,
  room: m.agenda_room_invalid,
  description: m.agenda_description_invalid,
}

const fieldAtPath = {
  title: 'title',
  day: 'day',
  startsAt: 'startsAt',
  endsAt: 'endsAt',
  room: 'room',
  description: 'description',
} as const

type PickedSpeaker = Session['speakers'][number]

function SessionForm({
  event,
  speakers,
  session,
  pending,
  error,
  onSave,
}: {
  event: Event
  speakers: Speaker[]
  session: Session | undefined
  pending: boolean
  error: string | null
  onSave: (input: SessionInput) => void
}) {
  const form = useForm({
    defaultValues: {
      title: session?.title ?? '',
      day: session?.day ?? 1,
      startsAt: session?.startsAt ?? '',
      endsAt: session?.endsAt ?? '',
      room: session?.room ?? '',
      description: session?.description ?? '',
      speakers: session?.speakers ?? [],
    },
    validators: {
      onSubmit: ({ value }) => {
        const result = sessionInput.safeParse(value)
        if (result.success) return undefined
        return { fields: issuesByField(result.error.issues, fieldAtPath, invalidMessage).fields }
      },
    },
    onSubmit: ({ value: { speakers, ...rest } }) =>
      onSave({ ...rest, speakerIds: speakers.map(({ id }) => id) }),
  })

  return (
    <form
      method="post"
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="title">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.agenda_field_title()}
            maxLength={sessionLimits.title}
            required
          />
        )}
      </form.Field>
      <form.Field name="day">
        {(field) => (
          <Field {...fieldProps(field)} label={m.agenda_field_day()}>
            {(control) => (
              <NativeSelect
                {...control}
                onBlur={field.handleBlur}
                value={field.state.value}
                onChange={(e) => field.handleChange(Number(e.target.value))}
              >
                {daysToChoose(event, [session?.day ?? 1, field.state.value]).map((day) => (
                  <NativeSelectOption key={day} value={day}>
                    {dayLabel(event, day, 'short')}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </Field>
        )}
      </form.Field>
      <div className="grid grid-cols-2 gap-4">
        <form.Field name="startsAt">
          {(field) => (
            <TextField
              {...textFieldProps(field)}
              label={m.agenda_field_starts_at()}
              type="time"
              required
            />
          )}
        </form.Field>
        <form.Field name="endsAt">
          {(field) => (
            <TextField
              {...textFieldProps(field)}
              label={m.agenda_field_ends_at()}
              hint={m.agenda_field_ends_at_hint()}
              type="time"
              required
            />
          )}
        </form.Field>
      </div>
      <form.Field name="room">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.agenda_field_room()}
            maxLength={sessionLimits.room}
          />
        )}
      </form.Field>
      <form.Field name="speakers">
        {(field) => (
          <SpeakerPicker
            speakers={speakers}
            picked={field.state.value}
            onPick={field.handleChange}
          />
        )}
      </form.Field>
      <form.Field name="description">
        {(field) => (
          <TextAreaField
            {...textFieldProps(field)}
            label={m.agenda_field_description()}
            maxLength={sessionLimits.description}
          />
        )}
      </form.Field>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? m.events_saving() : m.agenda_save()}
      </Button>
    </form>
  )
}

/** Picks a Session's Speakers from the Event's. One picked and since removed stays, to be unpicked. */
function SpeakerPicker({
  speakers,
  picked,
  onPick,
}: {
  speakers: Speaker[]
  picked: PickedSpeaker[]
  onPick: (picked: PickedSpeaker[]) => void
}) {
  const removed = picked.filter(({ id }) => !speakers.some((speaker) => speaker.id === id))
  const choices = [
    ...speakers.map(({ id, name }) => ({ id, name, label: name })),
    ...removed.map(({ id, name }) => ({ id, name, label: m.agenda_speaker_removed({ name }) })),
  ]
  const hint = !choices.length
    ? m.agenda_field_speakers_none()
    : picked.length > 1
      ? m.agenda_field_speakers_order({ names: picked.map(({ name }) => name).join(', ') })
      : m.agenda_field_speakers_hint()
  return (
    <fieldset className="min-w-0 space-y-1.5" aria-describedby="speakers-hint">
      <legend className="text-sm leading-tight font-semibold">{m.agenda_field_speakers()}</legend>
      {choices.length ? (
        <div className="max-h-48 space-y-2 overflow-y-auto border-y py-2 wrap-anywhere">
          {choices.map(({ id, name, label }) => (
            <Label key={id}>
              <input
                type="checkbox"
                checked={picked.some((speaker) => speaker.id === id)}
                onChange={(e) =>
                  onPick(
                    e.target.checked
                      ? [...picked, { id, name }]
                      : picked.filter((speaker) => speaker.id !== id),
                  )
                }
              />
              {label}
            </Label>
          ))}
        </div>
      ) : null}
      <p id="speakers-hint" className="text-sm wrap-anywhere text-muted-foreground">
        {hint}
      </p>
    </fieldset>
  )
}

/** Deletes a Session once the organizer confirms. */
function DeleteSession({ orgSlug, event, session }: AgendaProps & { session: Session }) {
  const queryClient = useQueryClient()
  const code = event.shortCode
  // The copy the person confirms. A background refetch mustn't have them delete a newer one unseen.
  const [loaded, setLoaded] = useState(session)
  const remove = useMutation(orpc.event.deleteSession.mutationOptions())

  return (
    <ConfirmCancel
      trigger={
        <Button
          variant="outline"
          size="sm"
          aria-label={m.agenda_delete_named({ title: session.title })}
          onClick={() => setLoaded(session)}
        >
          {m.agenda_delete()}
        </Button>
      }
      title={m.agenda_delete_title({ title: loaded.title })}
      description={[m.agenda_delete_description()]}
      keepLabel={m.agenda_delete_keep()}
      confirmLabel={m.agenda_delete()}
      pendingLabel={m.agenda_deleting()}
      mutation={remove}
      alert={
        isOutdated(remove.error) ? (
          <OutdatedAlert
            orgSlug={orgSlug}
            event={event}
            sessionId={session.id}
            onReloaded={(latest) => {
              if (latest) setLoaded(latest)
              remove.reset()
            }}
          />
        ) : null
      }
      onConfirm={(close) =>
        remove.mutate(
          { orgSlug, code, sessionId: session.id, version: loaded.version },
          {
            onSuccess: () => {
              cacheSessions(queryClient, orgSlug, code, (cached) =>
                cached.filter((each) => each.id !== session.id),
              )
              close()
            },
          },
        )
      }
    />
  )
}
