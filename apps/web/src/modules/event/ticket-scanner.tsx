import { isDefinedError } from '@orpc/client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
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
import { errorMessage } from '#/lib/orpc-errors'
import { attendeeName } from '#/modules/event/attendee-status'
import { invalidateEventSeats } from '#/modules/event/event.queries'
import { useQrCamera } from '#/modules/event/qr-camera'
import { dateList } from '#/modules/event/ticket-date'
import { formatInZone } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

type ScannerProps = {
  orgSlug: string
  code: string
  timeZone: string
  severalDays: boolean
}

export function TicketScanner({
  totals,
  onSearch,
  ...event
}: ScannerProps & {
  totals: string | null
  onSearch: () => void
}) {
  const [open, setOpen] = useState(false)
  const search = useRef(false)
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
          search.current = false
          e.preventDefault()
          onSearch()
        }}
      >
        <DialogHeader>
          <DialogTitle>{m.scan_tickets()}</DialogTitle>
          <DialogDescription aria-live="polite">{totals}</DialogDescription>
        </DialogHeader>
        {open ? <Camera {...event} /> : null}
        <DialogClose asChild>
          <Button
            variant="outline"
            onClick={() => {
              search.current = true
            }}
          >
            {m.scan_manual()}
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}

function Camera({ orgSlug, code, timeZone, severalDays }: ScannerProps) {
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
    scan.mutate({ orgSlug, code, token }),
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
            {admitted.dates || severalDays ? (
              <p className="font-medium">
                {admitted.dates ? dateList(admitted.dates) : m.ticket_types_admits_event()}
              </p>
            ) : null}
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
