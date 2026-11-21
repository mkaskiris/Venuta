import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import type { Attendee, Event } from '@venuta/core'
import { useMemo, useState } from 'react'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { errorMessage } from '#/lib/orpc-errors'
import {
  eventQuery,
  eventRegistrationsQuery,
  publishedEventQuery,
} from '#/modules/event/event.queries'
import { formatInZone } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

const features = tableFeatures({})
const column = createColumnHelper<typeof features, Attendee>()
const noAttendees: Attendee[] = []

function statusLabel({ status, cancelledBy }: Attendee) {
  if (status === 'active') return m.attendees_status_active()
  return cancelledBy === 'attendee'
    ? m.attendees_status_cancelled_by_attendee()
    : m.attendees_status_cancelled_by_organizer()
}

/**
 * The Event's Registrations, newest first, with the active count against
 * capacity. Every Member sees it; owners and admins (`canCancel`) cancel one.
 */
export function AttendeeList({
  orgSlug,
  event,
  canCancel,
}: {
  orgSlug: string
  event: Event
  canCancel: boolean
}) {
  const registrations = useInfiniteQuery(eventRegistrationsQuery(orgSlug, event.shortCode))
  const pages = registrations.data?.pages
  const data = useMemo(() => pages?.flatMap((page) => page.items) ?? noAttendees, [pages])
  const { shortCode, timeZone } = event
  const columns = useMemo(
    () =>
      column.columns([
        column.accessor('name', { header: () => m.attendees_name() }),
        column.accessor('email', { header: () => m.attendees_email() }),
        column.display({
          id: 'status',
          header: () => m.attendees_status(),
          cell: ({ row }) => statusLabel(row.original),
        }),
        column.accessor('registeredAt', {
          header: () => m.attendees_registered_at(),
          cell: ({ getValue }) => formatInZone(getValue(), timeZone),
        }),
        ...(canCancel
          ? [
              column.display({
                id: 'actions',
                header: () => <span className="sr-only">{m.attendees_actions()}</span>,
                cell: ({ row }) =>
                  row.original.status === 'active' ? (
                    <CancelAttendee orgSlug={orgSlug} code={shortCode} attendee={row.original} />
                  ) : null,
              }),
            ]
          : []),
      ]),
    [orgSlug, shortCode, timeZone, canCancel],
  )
  const table = useTable({ features, columns, data, getRowId: (row) => row.id })

  return (
    <section className="space-y-3">
      <header className="flex items-baseline justify-between gap-4">
        <h2 className="text-xl font-semibold">{m.attendees_title()}</h2>
        <p className="text-sm text-muted-foreground">
          {event.capacity === null
            ? m.attendees_count({ registered: event.registeredCount })
            : m.attendees_count_of({ registered: event.registeredCount, capacity: event.capacity })}
        </p>
      </header>
      {registrations.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      {pages && data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{m.attendees_empty()}</p>
      ) : null}
      {data.length ? (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((group) => (
                <TableRow key={group.id}>
                  {group.headers.map((header) => (
                    <TableHead key={header.id}>
                      {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      <LoadMore query={registrations} />
    </section>
  )
}

/** Cancels one attendee's Registration once the organizer confirms. */
function CancelAttendee({
  orgSlug,
  code,
  attendee,
}: {
  orgSlug: string
  code: string
  attendee: Attendee
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const cancel = useMutation(
    orpc.event.cancelAttendeeRegistration.mutationOptions({
      onSuccess: () => setOpen(false),
      // On failure too: the list may be stale, e.g. the attendee already cancelled.
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({
            queryKey: eventRegistrationsQuery(orgSlug, code).queryKey,
          }),
          queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey }),
          queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey }),
        ]),
    }),
  )

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (cancel.isPending) return
        cancel.reset()
        setOpen(next)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={m.attendees_cancel_label({ name: attendee.name })}
        >
          {m.attendees_cancel()}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{m.attendees_cancel_title({ name: attendee.name })}</AlertDialogTitle>
          <AlertDialogDescription>
            {m.attendees_cancel_description({ name: attendee.name })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {cancel.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(cancel.error)}</AlertDescription>
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={cancel.isPending}>
            {m.attendees_cancel_keep()}
          </AlertDialogCancel>
          {/* Not AlertDialogAction, which closes the dialog before the cancel lands. */}
          <Button
            variant="destructive"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate({ orgSlug, code, registrationId: attendee.id })}
          >
            {cancel.isPending ? m.attendees_cancelling() : m.attendees_cancel_confirm()}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
