import { type UseQueryResult, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Attendee } from '@venuta/core'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { ReloadAlert } from '#/components/reload-alert'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { attendeeName } from '#/modules/event/attendee-status'
import {
  attendeeSessionsQuery,
  type Event,
  invalidateRegistration,
  refreshSeats,
  sessionChoicesQuery,
} from '#/modules/event/event.queries'
import { isFixed, isIncluded, SessionPicker } from '#/modules/event/session-picker'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

type TicketsPage = Awaited<ReturnType<typeof client.event.getTickets>>

type Loaded = Awaited<ReturnType<typeof client.event.sessionChoices>>

/** The holder's button that opens the Sessions of their ticket to change them. */
export function ChangeSessions({
  code,
  event,
  ticket,
  holder,
  onSaved,
}: {
  code: string
  event: TicketsPage['event']
  ticket: TicketsPage['tickets'][number]
  holder: string
  onSaved: () => void
}) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const query = sessionChoicesQuery(code, ticket.id)
  const save = useMutation(
    orpc.event.changeSessions.mutationOptions({
      // Awaited, so a refusal shows together with the places left now.
      onError: () => queryClient.invalidateQueries({ queryKey: query.queryKey }),
      onSettled: () => invalidateRegistration(queryClient, code),
    }),
  )
  const label = { type: ticket.ticketType, holder }
  const chosen = ticket.sessions.length > 0
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        save.reset()
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={chosen ? m.sessions_change_label(label) : m.sessions_choose_label(label)}
        >
          {chosen ? m.sessions_change() : m.sessions_choose()}
        </Button>
      </DialogTrigger>
      <SessionsContent
        pending={save.isPending}
        title={chosen ? m.sessions_change_title() : m.sessions_choose_title()}
        description={m.sessions_hint()}
      >
        <HolderSessions
          code={code}
          event={event}
          registrationId={ticket.id}
          error={save.error}
          pending={save.isPending}
          onSave={(input) =>
            save.mutate(
              { code, registrationId: ticket.id, ...input },
              {
                onSuccess: () => {
                  setOpen(false)
                  onSaved()
                },
              },
            )
          }
          onReloaded={save.reset}
        />
      </SessionsContent>
    </Dialog>
  )
}

type Saving = Pick<ComponentProps<typeof SessionsForm>, 'error' | 'pending' | 'onSave'> & {
  onReloaded: () => void
}

/** Reads the choices only inside the open dialog, so each opening has the places left now. */
function HolderSessions({
  code,
  registrationId,
  ...form
}: Saving & { code: string; registrationId: string; event: TicketsPage['event'] }) {
  const queryClient = useQueryClient()
  const query = sessionChoicesQuery(code, registrationId)
  return (
    <LoadedForm
      {...form}
      read={useQuery(query)}
      canChange
      onReload={() => queryClient.fetchQuery({ ...query, staleTime: 0 })}
    />
  )
}

type OpenedSessions = {
  orgSlug: string
  event: Event
  attendee: Attendee
  /** Whether the viewer may change them, while the Event lets anyone. */
  canChange: boolean
}

/** The Sessions of an attendee's ticket, for a Member. Key it by opening, so each starts afresh. */
export function AttendeeSessions({
  open,
  onClose,
  onCloseAutoFocus,
  ...opened
}: OpenedSessions & { open: boolean; onClose: () => void } & Pick<
    ComponentProps<typeof DialogContent>,
    'onCloseAutoFocus'
  >) {
  const { orgSlug, event, attendee, canChange } = opened
  const code = event.shortCode
  const queryClient = useQueryClient()
  const { queryKey } = attendeeSessionsQuery(orgSlug, code, attendee.id)
  const save = useMutation(
    orpc.event.changeAttendeeSessions.mutationOptions({
      onError: () => queryClient.invalidateQueries({ queryKey }),
      onSettled: () =>
        Promise.all([
          refreshSeats(queryClient, orgSlug, code),
          invalidateRegistration(queryClient, code),
        ]),
    }),
  )
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <SessionsContent
        pending={save.isPending}
        title={m.attendees_sessions_label({ name: attendeeName(attendee) })}
        description={
          canChange && event.agendaPublishedAt === null
            ? m.attendees_sessions_hidden()
            : m.attendees_sessions_description()
        }
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <MemberSessions
          {...opened}
          error={save.error}
          pending={save.isPending}
          onSave={(input) =>
            save.mutate(
              { orgSlug, code, registrationId: attendee.id, ...input },
              { onSuccess: onClose },
            )
          }
          onReloaded={save.reset}
        />
      </SessionsContent>
    </Dialog>
  )
}

function MemberSessions({ orgSlug, attendee, ...form }: Saving & OpenedSessions) {
  const queryClient = useQueryClient()
  const query = attendeeSessionsQuery(orgSlug, form.event.shortCode, attendee.id)
  return (
    <LoadedForm
      {...form}
      read={useQuery(query)}
      onReload={() => queryClient.fetchQuery({ ...query, staleTime: 0 })}
    />
  )
}

/** A dialog whose `children` scroll between its title and their own fixed button. */
function SessionsContent({
  title,
  description,
  children,
  ...content
}: { title: string; description: string; children: ReactNode } & Pick<
  ComponentProps<typeof DialogContent>,
  'pending' | 'onCloseAutoFocus'
>) {
  return (
    <DialogContent className="flex max-h-[95dvh] flex-col gap-0 overflow-hidden p-0" {...content}>
      <div className="px-6 pt-6 pb-4">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
      </div>
      {children}
    </DialogContent>
  )
}

function LoadedForm({
  read: { data, isError },
  canChange,
  onReload,
  onReloaded,
  ...form
}: Omit<ComponentProps<typeof SessionsForm>, 'loaded' | 'readOnly'> & {
  read: Pick<UseQueryResult<Loaded>, 'data' | 'isError'>
  canChange: boolean
  onReloaded: () => void
}) {
  // A Reload remounts the form with the latest places and the ticket's version.
  const [loads, setLoads] = useState(0)
  if (data)
    return (
      <SessionsForm
        key={loads}
        {...form}
        loaded={data}
        readOnly={!canChange || !data.changeable}
        onReload={async () => {
          await onReload()
          onReloaded()
          setLoads(loads + 1)
        }}
      />
    )
  return (
    <div className="px-6 pb-6">
      {isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : (
        <p className="text-sm text-muted-foreground">{m.load_more_loading()}</p>
      )}
    </div>
  )
}

function SessionsForm({
  event,
  loaded: { version: latest, number, choices },
  readOnly,
  error,
  pending,
  onSave,
  onReload,
}: {
  event: ComponentProps<typeof SessionPicker>['event']
  loaded: Loaded
  readOnly: boolean
  /** Why the last save was refused. */
  error: Error | null
  pending: boolean
  onSave: (input: { version: number; sessionIds: string[] }) => void
  onReload: () => Promise<unknown>
}) {
  // A background refetch must not change the version this edit started from (ADR 0005).
  const [version] = useState(latest)
  const [picked, setPicked] = useState(() => choices.flatMap(({ id, held }) => (held ? [id] : [])))
  const conflict = isCode(error, 'REGISTRATION_CONFLICT')
  const message = conflict ? null : errorMessage(error)
  // One deleted or opened to everyone since it was picked can't be sent, nor one given up that is fixed.
  const sessionIds = choices
    .filter((choice) => isFixed(choice) || (picked.includes(choice.id) && !isIncluded(choice)))
    .map(({ id }) => id)
  const missing = number ? Math.max(0, number.least - sessionIds.length) : 0
  const spare = number ? number.most - sessionIds.length : 0
  if (!choices.length)
    return <p className="px-6 pb-6 text-sm text-muted-foreground">{m.sessions_nothing()}</p>
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(submit) => {
        submit.preventDefault()
        if (!pending && !conflict) onSave({ version, sessionIds })
      }}
    >
      <div className="min-h-0 overflow-y-auto">
        <SessionPicker
          event={event}
          choices={choices}
          picked={sessionIds}
          number={number}
          readOnly={readOnly}
          // A Reload would drop what is picked after the conflict.
          pending={pending || conflict}
          onPick={setPicked}
        />
      </div>
      {readOnly ? null : (
        <div className="grid shrink-0 gap-3 border-t px-6 py-4">
          {message ? (
            <Alert variant="destructive">
              <AlertDescription>
                <span className="wrap-anywhere">{message}</span>
              </AlertDescription>
            </Alert>
          ) : null}
          {conflict ? (
            <ReloadAlert message={m.registration_conflict()} onReload={onReload} />
          ) : null}
          {!missing && spare > 0 ? (
            <p className="text-sm text-muted-foreground">
              {m.sessions_can_have_more({ count: spare })}
            </p>
          ) : null}
          <Button
            type="submit"
            size="lg"
            disabled={missing > 0}
            pending={conflict}
            working={pending}
          >
            {pending
              ? m.registration_ticket_saving()
              : missing
                ? m.sessions_pick_more({ count: missing })
                : m.sessions_save()}
          </Button>
        </div>
      )}
    </form>
  )
}
