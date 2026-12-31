import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { Session } from '@venuta/core'
import {
  isSameTime,
  type SessionInput,
  sessionInput,
  sessionLimits,
  tellsHolders,
} from '@venuta/core/rules'
import { Plus } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { CheckedForm } from '#/components/checked-form'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { ReloadAlert } from '#/components/reload-alert'
import { Field, TextAreaField, TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import { CapacityBar } from '#/components/ui/capacity-bar'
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
  DialogContent,
  DialogHeader,
  DialogMessage,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { fieldProps, textFieldProps } from '#/lib/form-field'
import { checkedBy, issuesByField } from '#/lib/form-issues'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { byDay, dayLabel, daysToChoose, sessionTimes } from '#/modules/event/agenda-days'
import {
  cacheSessions,
  type Event,
  type Performer,
  performersQuery,
  sessionsQuery,
} from '#/modules/event/event.queries'
import { sections } from '#/modules/event/event-sections'
import { type EventWriter, useSettingHandlers, WriteRefusal } from '#/modules/event/event-writer'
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
  const { data: performers } = useSuspenseQuery(performersQuery(orgSlug, event.shortCode))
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
                performers={performers}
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
                  <SessionChoices orgSlug={orgSlug} slug={event.slug} session={session} />
                  {readOnly ? null : (
                    <div className="flex gap-2">
                      <SessionDialog
                        orgSlug={orgSlug}
                        event={event}
                        performers={performers}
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

function AgendaVisibility({ text, ...writer }: EventWriter & { text: string }) {
  const { orgSlug, event, version, writing } = writer
  const change = useMutation(orpc.event.setAgendaShown.mutationOptions(useSettingHandlers(writer)))
  const shown = event.agendaPublishedAt !== null
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p>{text}</p>
        <Button
          variant="outline"
          pending={writing}
          onClick={() => change.mutate({ orgSlug, code: event.shortCode, version, shown: !shown })}
        >
          {shown ? m.agenda_hide() : m.agenda_show()}
        </Button>
      </div>
      <WriteRefusal writer={writer} error={change.error} />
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
  const where = [session.room, session.performers.map(({ name }) => name).join(', ')]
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

/** One opened to everyone keeps the link to its list while it has Check-ins to undo. */
function SessionChoices({
  orgSlug,
  slug,
  session: { id, title, entry, places, chosenCount: count, checkedInCount },
}: {
  orgSlug: string
  slug: string
  session: Session
}) {
  return (
    <div className="order-last w-full space-y-1.5 text-sm sm:order-none sm:w-40">
      <p className="tabular-nums">
        {entry === 'open'
          ? m.agenda_open()
          : places === null
            ? m.agenda_chosen({ count })
            : m.agenda_chosen_of({ count, places })}
      </p>
      {places === null ? null : <CapacityBar taken={count} capacity={places} />}
      {entry === 'chosen' || checkedInCount ? (
        <Link
          to={sections.attendees.to}
          params={{ orgSlug, slug }}
          search={{ session: id }}
          aria-label={m.agenda_who_chose_label({ title })}
          className="underline"
        >
          {m.agenda_who_chose()}
        </Link>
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
  return (
    <ReloadAlert
      message={m.agenda_conflict()}
      onReload={async () => {
        const code = event.shortCode
        const sessions = await queryClient.fetchQuery({
          ...sessionsQuery(orgSlug, code),
          staleTime: 0,
        })
        // Read after the Sessions, so a Performer they name and this lacks really was removed.
        await queryClient.fetchQuery({ ...performersQuery(orgSlug, code), staleTime: 0 })
        onReloaded(sessions.find(({ id }) => id === sessionId))
      }}
    />
  )
}

/** Whether moving or deleting the Session first says how many chose it. */
function asksFirst(session: Session, event: Event) {
  return session.chosenCount > 0 && tellsHolders(session, event, new Date())
}

/** Adds a Session, or edits `session`, in a dialog. */
function SessionDialog({
  orgSlug,
  event,
  performers,
  session,
  trigger,
  onOpenChange,
}: AgendaProps & {
  performers: Performer[]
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
    // The form then marks which of the picked Performers is gone.
    if (isCode(error, 'PERFORMER_NOT_ON_EVENT')) {
      void queryClient.invalidateQueries({ queryKey: performersQuery(orgSlug, code).queryKey })
    }
  }
  const add = useMutation(orpc.event.addSession.mutationOptions({ onSuccess: onSaved, onError }))
  const update = useMutation(
    orpc.event.updateSession.mutationOptions({ onSuccess: onSaved, onError }),
  )
  const save = loaded ? update : add
  // What the form saves once the organizer confirms its new day or time.
  const [moving, setMoving] = useState<SessionInput | null>(null)
  const saveLoaded = ({ id: sessionId, version }: Session, input: SessionInput, email?: boolean) =>
    update.mutate({ orgSlug, code, sessionId, version, session: input, emailHolders: email })
  const outdated = loaded && isOutdated(update.error) ? loaded : null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        save.reset()
        setLoaded(session)
        show(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        pending={save.isPending}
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
          performers={performers}
          session={loaded}
          pending={save.isPending}
          error={outdated ? null : errorMessage(save.error)}
          onSave={(input) => {
            if (!loaded) add.mutate({ orgSlug, code, session: input })
            else if (asksFirst(loaded, event) && !isSameTime(loaded, input)) setMoving(input)
            else saveLoaded(loaded, input)
          }}
        />
        {loaded && moving ? (
          <ConfirmMove
            session={loaded}
            onClose={() => setMoving(null)}
            onConfirm={(emailHolders) => saveLoaded(loaded, moving, emailHolders)}
          />
        ) : null}
        <DialogMessage>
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
        </DialogMessage>
      </DialogContent>
    </Dialog>
  )
}

/** Says how many chose the Session before it moves, and asks whether to email them. */
function ConfirmMove({
  session: { title, chosenCount: count },
  onClose,
  onConfirm,
}: {
  session: Session
  onClose: () => void
  onConfirm: (emailHolders: boolean) => void
}) {
  const [emailHolders, setEmailHolders] = useState(true)
  return (
    <AlertDialog open onOpenChange={onClose}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{m.agenda_move_title({ title })}</AlertDialogTitle>
          <AlertDialogDescription>{m.agenda_move_chosen({ count })}</AlertDialogDescription>
        </AlertDialogHeader>
        <Label>
          <input
            type="checkbox"
            checked={emailHolders}
            onChange={(e) => setEmailHolders(e.target.checked)}
          />
          {m.agenda_move_email()}
        </Label>
        <AlertDialogFooter>
          <AlertDialogCancel>{m.agenda_move_back()}</AlertDialogCancel>
          <AlertDialogAction onClick={() => onConfirm(emailHolders)}>
            {m.agenda_save()}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const invalidMessage = {
  title: m.agenda_title_invalid,
  day: m.agenda_day_invalid,
  startsAt: m.agenda_starts_at_missing,
  endsAt: m.agenda_ends_at_missing,
  room: m.agenda_room_invalid,
  places: m.events_capacity_invalid,
  description: m.agenda_description_invalid,
}

const fieldAtPath = {
  title: 'title',
  day: 'day',
  startsAt: 'startsAt',
  endsAt: 'endsAt',
  room: 'room',
  places: 'places',
  description: 'description',
} as const

type PickedPerformer = Session['performers'][number]

type SessionValues = Omit<SessionInput, 'performerIds' | 'places'> & {
  performers: PickedPerformer[]
  places: string
}

function toInput({ performers, places, ...rest }: SessionValues): SessionInput {
  return {
    ...rest,
    places: rest.entry === 'chosen' && places.trim() ? Number(places) : null,
    performerIds: performers.map(({ id }) => id),
  }
}

function checkSession(values: SessionValues) {
  const { error } = sessionInput.safeParse(toInput(values))
  if (!error) return undefined
  const { fields } = issuesByField(error.issues, fieldAtPath, invalidMessage, values)
  // The schema compares the times only once every other field is valid.
  if (values.endsAt && values.endsAt === values.startsAt) fields.endsAt = m.agenda_ends_at_same()
  return { fields }
}

function SessionForm({
  event,
  performers,
  session,
  pending,
  error,
  onSave,
}: {
  event: Event
  performers: Performer[]
  session: Session | undefined
  pending: boolean
  error: string | null
  onSave: (input: SessionInput) => void
}) {
  const defaultValues: SessionValues = {
    title: session?.title ?? '',
    day: session?.day ?? 1,
    startsAt: session?.startsAt ?? '',
    endsAt: session?.endsAt ?? '',
    room: session?.room ?? '',
    entry: session?.entry ?? 'chosen',
    places: session?.places == null ? '' : String(session.places),
    description: session?.description ?? '',
    performers: session?.performers ?? [],
  }
  const form = useForm({
    defaultValues,
    ...checkedBy(checkSession),
    onSubmit: ({ value }) => onSave(toInput(value)),
  })
  // Settings give nobody a place, so holders of a ticket don't have one in what people choose from now on.
  const newToHolders = event.registeredCount > 0 && session?.entry !== 'chosen'

  return (
    <CheckedForm form={form}>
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
      <form.Field name="entry">
        {(field) => (
          <div className="space-y-1.5">
            <Label>
              <input
                type="checkbox"
                aria-describedby="entry-hint"
                checked={field.state.value === 'chosen'}
                onChange={(e) => field.handleChange(e.target.checked ? 'chosen' : 'open')}
              />
              {m.agenda_field_chosen()}
            </Label>
            <p id="entry-hint" className="text-sm text-muted-foreground">
              {newToHolders && field.state.value === 'chosen'
                ? m.agenda_chosen_after_sales()
                : m.agenda_field_chosen_hint()}
            </p>
          </div>
        )}
      </form.Field>
      <form.Subscribe selector={(state) => state.values.entry}>
        {(entry) =>
          entry === 'open' ? null : (
            <form.Field name="places">
              {(field) => (
                <TextField
                  {...textFieldProps(field)}
                  label={m.agenda_field_places()}
                  hint={m.agenda_field_places_hint()}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={sessionLimits.places}
                  step={1}
                />
              )}
            </form.Field>
          )
        }
      </form.Subscribe>
      <form.Field name="performers">
        {(field) => (
          <PerformerPicker
            performers={performers}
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
      <DialogMessage>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </DialogMessage>
      <div className="flex justify-end">
        <Button type="submit" working={pending}>
          {pending ? m.events_saving() : m.agenda_save()}
        </Button>
      </div>
    </CheckedForm>
  )
}

/** Picks a Session's Performers from the Event's. One picked and since removed stays, to be unpicked. */
function PerformerPicker({
  performers,
  picked,
  onPick,
}: {
  performers: Performer[]
  picked: PickedPerformer[]
  onPick: (picked: PickedPerformer[]) => void
}) {
  const removed = picked.filter(({ id }) => !performers.some((performer) => performer.id === id))
  const choices = [
    ...performers.map(({ id, name }) => ({ id, name, label: name })),
    ...removed.map(({ id, name }) => ({ id, name, label: m.agenda_performer_removed({ name }) })),
  ]
  const hint = !choices.length
    ? m.agenda_field_performers_none()
    : picked.length > 1
      ? m.agenda_field_performers_order({ names: picked.map(({ name }) => name).join(', ') })
      : m.agenda_field_performers_hint()
  return (
    <fieldset className="min-w-0 space-y-1.5" aria-describedby="performers-hint">
      <legend className="text-sm leading-tight font-semibold">{m.agenda_field_performers()}</legend>
      {choices.length ? (
        <div className="max-h-48 space-y-2 overflow-y-auto border-y py-2 wrap-anywhere">
          {choices.map(({ id, name, label }) => (
            <Label key={id}>
              <input
                type="checkbox"
                checked={picked.some((performer) => performer.id === id)}
                onChange={(e) =>
                  onPick(
                    e.target.checked
                      ? [...picked, { id, name }]
                      : picked.filter((performer) => performer.id !== id),
                  )
                }
              />
              {label}
            </Label>
          ))}
        </div>
      ) : null}
      <p id="performers-hint" className="text-sm wrap-anywhere text-muted-foreground">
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
      description={[
        ...(asksFirst(loaded, event)
          ? [m.agenda_delete_chosen({ count: loaded.chosenCount })]
          : []),
        m.agenda_delete_description(),
      ]}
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
