import { isDefinedError } from '@orpc/client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Session } from '@venuta/core'
import { lastDayOf } from '@venuta/core/rules'
import { CircleCheck, ScanQrCode, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { errorMessage } from '#/lib/orpc-errors'
import { attendeeName } from '#/modules/event/attendee-status'
import { doorSessions, sessionAttendance, sessionOption } from '#/modules/event/door-sessions'
import {
  type Event,
  invalidateEventSeats,
  livePolling,
  sessionsQuery,
} from '#/modules/event/event.queries'
import { useQrCamera } from '#/modules/event/qr-camera'
import { dateList } from '#/modules/event/ticket-date'
import { formatClockTime, formatInZone } from '#/modules/event/wall-clock'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

type Scanned = Awaited<ReturnType<typeof client.event.checkInByCode>>

type DoorProps = {
  orgSlug: string
  event: Event
  entranceCount: string | null
  startAt: Session | undefined
}

/** `onSearch` gets the id of the Session whose door it was at, if any. */
export function TicketScanner({
  onSearch,
  ...door
}: DoorProps & { onSearch: (sessionId: string | undefined) => void }) {
  const [open, setOpen] = useState(false)
  const search = useRef<{ sessionId: string | undefined }>(null)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <ScanQrCode aria-hidden />
          {m.scan_tickets()}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[95dvh] overflow-y-auto"
        onCloseAutoFocus={(e) => {
          if (!search.current) return
          const { sessionId } = search.current
          search.current = null
          e.preventDefault()
          onSearch(sessionId)
        }}
      >
        <Door
          {...door}
          onSearch={(sessionId) => {
            search.current = { sessionId }
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted with the open dialog, so it keeps the picked Session until the scanner closes. */
function Door({
  orgSlug,
  event,
  entranceCount,
  startAt,
  onSearch,
}: DoorProps & { onSearch: (sessionId: string | undefined) => void }) {
  const [picked, setPicked] = useState(startAt)
  const { data: sessions } = useQuery({
    ...sessionsQuery(orgSlug, event.shortCode),
    ...(picked ? livePolling : {}),
  })
  const session = sessions?.find(({ id }) => id === picked?.id) ?? picked
  return (
    <>
      <DialogHeader>
        <DialogTitle>{m.scan_tickets()}</DialogTitle>
        <DialogDescription aria-live="polite">
          {session ? sessionAttendance(session) : entranceCount}
        </DialogDescription>
      </DialogHeader>
      <Camera
        orgSlug={orgSlug}
        event={event}
        session={session}
        offered={doorSessions(event, sessions, session)}
        onPick={setPicked}
      />
      <DialogClose asChild>
        <Button variant="outline" onClick={() => onSearch(session?.id)}>
          {m.scan_manual()}
        </Button>
      </DialogClose>
    </>
  )
}

function Camera({
  orgSlug,
  event,
  session,
  offered,
  onPick,
}: Pick<DoorProps, 'orgSlug' | 'event'> & {
  session: Session | undefined
  offered: Session[]
  onPick: (session: Session | undefined) => void
}) {
  const { shortCode: code, timeZone } = event
  const sessionId = session?.id
  const queryClient = useQueryClient()
  // Never queue an admission or Undo for when the phone reconnects.
  const immediate = {
    networkMode: 'always',
    retry: false,
    onSettled: () => {
      void invalidateEventSeats(queryClient, orgSlug, code)
    },
  } as const
  const scan = useMutation(orpc.event.checkInByCode.mutationOptions(immediate))
  const undo = useMutation(orpc.event.undoCheckIn.mutationOptions(immediate))
  const { video, state } = useQrCamera(scan.isIdle, (token) =>
    scan.mutate({ orgSlug, code, token, sessionId }),
  )
  const admitted = scan.data
  const name = admitted ? attendeeName(admitted) : ''
  const trouble = {
    denied: m.scan_camera_denied,
    unsupported: m.scan_camera_unsupported,
    failed: m.scan_camera_failed,
    starting: null,
    on: null,
  }[state]

  return (
    <div className="grid min-w-0 gap-3 wrap-anywhere">
      {offered.length ? (
        <Label className="grid min-w-0 gap-1.5">
          {m.scan_door()}
          <NativeSelect
            fullWidth
            aria-disabled={scan.isPending || undo.isPending || undefined}
            value={sessionId ?? ''}
            onChange={({ target }) => {
              if (scan.isPending || undo.isPending) return
              onPick(offered.find(({ id }) => id === target.value))
              undo.reset()
              scan.reset()
            }}
          >
            <NativeSelectOption value="">{m.scan_entrance()}</NativeSelectOption>
            {offered.map((each) => (
              <NativeSelectOption key={each.id} value={each.id}>
                {sessionOption(event, each)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Label>
      ) : null}
      <video
        ref={video}
        aria-label={m.scan_camera_label()}
        muted
        playsInline
        hidden={!!trouble}
        className="aspect-square max-h-[40dvh] w-full rounded-lg bg-black object-contain"
      />
      {trouble ? (
        <Alert variant="destructive">
          <AlertDescription>{trouble()}</AlertDescription>
        </Alert>
      ) : null}
      <div aria-live="polite" className="text-sm text-muted-foreground">
        {state === 'starting' ? m.scan_camera_starting() : null}
        {state === 'on' && scan.isIdle ? m.scan_scanning() : null}
        {scan.isPending ? m.scan_checking() : null}
      </div>
      {scan.isError ? (
        <Alert variant="destructive">
          <AlertDescription>
            {isDefinedError(scan.error) ? scan.error.message : m.scan_unconfirmed()}
          </AlertDescription>
        </Alert>
      ) : null}
      {admitted ? (
        <Alert variant={admitted.alreadyCheckedIn ? 'destructive' : 'default'}>
          {admitted.alreadyCheckedIn ? (
            <TriangleAlert aria-hidden />
          ) : undo.isSuccess ? null : (
            <CircleCheck aria-hidden />
          )}
          <AlertTitle>
            {admitted.alreadyCheckedIn
              ? m.scan_already_checked_in({ time: formatInZone(admitted.checkedInAt, timeZone) })
              : undo.isSuccess
                ? m.scan_undone()
                : m.scan_checked_in()}
          </AlertTitle>
          <AlertDescription>
            <p className="font-medium">{name}</p>
            {admitted.buyer ? <p>{m.attendees_buyer(admitted.buyer)}</p> : null}
            <p>{admitted.ticketType}</p>
            {session ? null : <Admits admits={admitted.admits} event={event} />}
          </AlertDescription>
        </Alert>
      ) : null}
      {undo.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(undo.error)}</AlertDescription>
        </Alert>
      ) : null}
      {scan.isSuccess || scan.isError ? (
        <div className="flex flex-wrap gap-2">
          <Button
            pending={undo.isPending}
            onClick={() => {
              undo.reset()
              scan.reset()
            }}
          >
            {m.scan_next()}
          </Button>
          {admitted && !admitted.alreadyCheckedIn && !undo.isSuccess ? (
            <Button
              variant="outline"
              pending={undo.isPending}
              aria-label={m.attendees_undo_check_in_label({ name })}
              onClick={() =>
                undo.mutate({
                  orgSlug,
                  code,
                  registrationId: admitted.registrationId,
                  version: admitted.version,
                  sessionId,
                })
              }
            >
              {m.attendees_undo_check_in()}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** What the entrance let the ticket in for. A one-day Event has nothing to add about the whole of it. */
function Admits({
  admits,
  event,
}: {
  admits: Scanned['admits']
  event: Parameters<typeof lastDayOf>[0]
}) {
  switch (admits.kind) {
    case 'event':
      return lastDayOf(event) > 1 ? (
        <p className="font-medium">{m.ticket_types_admits_event()}</p>
      ) : null
    case 'days':
      return <p className="font-medium">{dateList(admits.days)}</p>
    case 'sessions':
      return (
        <>
          <p>{m.scan_sessions_today()}</p>
          <ul className="font-medium">
            {admits.today.map(({ id, title, startsAt }) => (
              <li key={id}>
                {formatClockTime(startsAt)} · {title}
              </li>
            ))}
          </ul>
        </>
      )
  }
}
