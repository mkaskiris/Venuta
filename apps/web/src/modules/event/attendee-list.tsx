import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import type { Attendee } from '@venuta/core'
import { type AttendanceFilter, attendanceFilters, searchLimits } from '@venuta/core/rules'
import { useMemo, useRef, useState } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { StatusText } from '#/components/ui/status-text'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { errorMessage } from '#/lib/orpc-errors'
import { useSearchBox } from '#/lib/search-box'
import {
  attendeeName,
  attendeeStatus,
  canCancelAttendee,
  paymentLabel,
} from '#/modules/event/attendee-status'
import {
  type Event,
  eventAttendanceQuery,
  eventQuery,
  eventRegistrationsQuery,
  invalidateEventSeats,
  livePolling,
  publishedEventQuery,
} from '#/modules/event/event.queries'
import { checkInOpen, hasEnded } from '#/modules/event/event-writer'
import { priceLabel } from '#/modules/event/price'
import { TicketScanner } from '#/modules/event/ticket-scanner'
import { formatInZone } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

const features = tableFeatures({})
const column = createColumnHelper<typeof features, Attendee>()
const noAttendees: Attendee[] = []

const attendanceLabels = {
  checked_in: () => m.attendees_attendance_checked_in(),
  not_checked_in: () => m.attendees_attendance_not_checked_in(),
} satisfies Record<AttendanceFilter, () => string>

/**
 * The Event's Registrations, newest first, each with its Ticket Type, its Buyer unless they
 * hold it, its status, price and where its payment stands after refunds made in Stripe, with
 * the active count against capacity, how many active seats are checked in, and how many paid
 * Orders still need a refund. Every Member sees it, searches it by Attendee or Buyer, narrows
 * it to the active seats checked in or not, and checks seats in or undoes their Check-in;
 * owners and admins (`canCancel`) cancel one until the Event ends, and get the Stripe link of
 * each one needing a refund, and of each invoice whose refund should have a credit note.
 * Until a new search or filter answers, the last results stay on screen but can't be used.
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
  const queryClient = useQueryClient()
  const searchField = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [attendance, setAttendance] = useState<AttendanceFilter>()
  const searchBox = useSearchBox((text) => show({ search: text, attendance }))
  const registrations = useInfiniteQuery({
    ...eventRegistrationsQuery(orgSlug, event.shortCode, search, attendance),
    ...livePolling,
  })
  const totals = useQuery({ ...eventAttendanceQuery(orgSlug, event.shortCode), ...livePolling })
  const liveCount = totals.data ? m.attendees_attendance(totals.data) : null
  // Not `placeholderData`: a failed search drops it, and each refresh after that brings it back.
  const [shown, setShown] = useState<{
    results: NonNullable<typeof registrations.data>
    search: string
    attendance: AttendanceFilter | undefined
  }>()
  if (registrations.data && registrations.data !== shown?.results)
    setShown({ results: registrations.data, search: search.trim(), attendance })
  const outdated = shown !== undefined && !registrations.data
  const failed =
    registrations.isError || (registrations.isPending && registrations.errorUpdateCount > 0)
  const pages = shown?.results.pages
  const data = useMemo(() => pages?.flatMap((page) => page.items) ?? noAttendees, [pages])
  // Every page counts the whole Event; the first is always loaded.
  const needsRefundCount = pages?.[0]?.needsRefundCount ?? 0
  const { shortCode, timeZone, currency } = event
  const canCheckIn = checkInOpen(event)
  const ended = hasEnded(event)
  const columns = useMemo(
    () =>
      column.columns([
        column.accessor('name', {
          header: () => m.attendees_name(),
          cell: ({ row: { original } }) => (
            <>
              {attendeeName(original)}
              {original.buyer ? (
                <p className="max-w-52 text-sm whitespace-normal text-muted-foreground wrap-anywhere">
                  {m.attendees_buyer(original.buyer)}
                </p>
              ) : null}
            </>
          ),
        }),
        column.accessor('ticketType', { header: () => m.attendees_ticket_type() }),
        column.accessor('email', { header: () => m.attendees_email() }),
        column.display({
          id: 'status',
          header: () => m.attendees_status(),
          cell: ({ row: { original } }) => (
            <>
              <StatusText variant={attendeeStatus(original)} />
              <p className="text-sm text-muted-foreground">
                {'unclaimed' in original ? m.attendees_unclaimed() : m.attendees_claimed()}
              </p>
            </>
          ),
        }),
        column.accessor('priceCents', {
          header: () => m.attendees_price(),
          cell: ({ getValue }) => priceLabel(getValue(), currency),
        }),
        column.display({
          id: 'payment',
          header: () => m.attendees_payment(),
          cell: ({ row }) => {
            const name = attendeeName(row.original)
            const { payment, paymentUrl, invoiceUrl, checkCreditNote } = row.original
            const label = paymentLabel(payment, currency)
            // Only owners and admins get `paymentUrl` and `invoiceUrl`.
            const refundLink = payment?.status === 'needs_refund' && paymentUrl
            if (!refundLink && !checkCreditNote) return label
            return (
              <span className="flex flex-col gap-1">
                <span className="flex gap-2">
                  {label}
                  {refundLink ? (
                    <a
                      href={paymentUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={m.attendees_payment_open_in_stripe_label({ name })}
                      className="underline"
                    >
                      {m.attendees_payment_open_in_stripe()}
                    </a>
                  ) : null}
                </span>
                {checkCreditNote ? (
                  <span className="flex gap-2">
                    {m.attendees_payment_check_credit_note()}
                    {invoiceUrl ? (
                      <a
                        href={invoiceUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={m.attendees_payment_open_invoice_label({ name })}
                        className="underline"
                      >
                        {m.attendees_payment_open_invoice()}
                      </a>
                    ) : null}
                  </span>
                ) : null}
              </span>
            )
          },
        }),
        column.accessor('registeredAt', {
          header: () => m.attendees_registered_at(),
          cell: ({ getValue }) => formatInZone(getValue(), timeZone),
        }),
        column.display({
          id: 'actions',
          header: () => <span className="sr-only">{m.attendees_actions()}</span>,
          cell: ({ row }) => (
            <SeatActions
              orgSlug={orgSlug}
              code={shortCode}
              timeZone={timeZone}
              attendee={row.original}
              checkInOpen={canCheckIn}
              canCancel={canCancel && !ended}
            />
          ),
        }),
      ]),
    [orgSlug, shortCode, timeZone, currency, canCancel, canCheckIn, ended],
  )
  const table = useTable({ features, columns, data, getRowId: (row) => row.id })

  function show(next: { search: string; attendance: AttendanceFilter | undefined }) {
    if (next.search.trim() !== search.trim() || next.attendance !== attendance) {
      // A revisited list would otherwise restore every page previously loaded.
      const { queryKey } = eventRegistrationsQuery(orgSlug, shortCode, next.search, next.attendance)
      void queryClient.resetQueries({ queryKey, exact: true })
    }
    setSearch(next.search)
    setAttendance(next.attendance)
  }

  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-2xl">{m.attendees_title()}</h2>
        <div className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
          <p>
            {event.capacity === null
              ? m.attendees_count({ registered: event.registeredCount })
              : m.attendees_count_of({
                  registered: event.registeredCount,
                  capacity: event.capacity,
                })}
          </p>
          <output>{liveCount}</output>
        </div>
      </header>
      {needsRefundCount > 0 ? (
        <p className="text-sm font-medium">
          {m.attendees_needs_refund_count({ count: needsRefundCount })}
        </p>
      ) : null}
      {failed ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex w-full max-w-sm flex-col gap-2">
          <Label htmlFor="attendee-search">{m.attendees_search()}</Label>
          <Input
            ref={searchField}
            id="attendee-search"
            type="search"
            placeholder={m.attendees_search_placeholder()}
            maxLength={searchLimits.text}
            value={searchBox.text}
            onChange={(change) => searchBox.type(change.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="attendee-attendance">{m.attendees_attendance_filter()}</Label>
          <NativeSelect
            id="attendee-attendance"
            value={attendance ?? 'all'}
            onChange={(change) =>
              show({
                search: searchBox.takeText(),
                attendance: attendanceFilters.find((filter) => filter === change.target.value),
              })
            }
          >
            <NativeSelectOption value="all">{m.attendees_attendance_all()}</NativeSelectOption>
            {attendanceFilters.map((filter) => (
              <NativeSelectOption key={filter} value={filter}>
                {attendanceLabels[filter]()}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        {canCheckIn ? (
          <TicketScanner
            key={event.id}
            orgSlug={orgSlug}
            code={shortCode}
            timeZone={timeZone}
            totals={liveCount}
            onSearch={() => searchField.current?.focus()}
          />
        ) : null}
      </div>
      {registrations.isPending && !shown ? (
        <p className="text-sm text-muted-foreground">{m.load_more_loading()}</p>
      ) : null}
      {/* Outside the inert results, which assistive technology skips. */}
      <p aria-live="polite" className="sr-only">
        {outdated && !failed ? m.attendees_updating() : null}
      </p>
      <div
        inert={outdated}
        className={outdated ? 'opacity-50 transition-opacity delay-200' : undefined}
      >
        {shown && data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {shown.search
              ? m.attendees_search_empty({ search: shown.search })
              : shown.attendance
                ? m.attendees_attendance_empty()
                : m.attendees_empty()}
          </p>
        ) : null}
        {data.length ? (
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
        ) : null}
      </div>
      <LoadMore query={registrations} />
    </section>
  )
}

/** Refreshes what a change to one of the Event's seats shows, even after a refusal. */
function useRefreshSeats(orgSlug: string, code: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      invalidateEventSeats(queryClient, orgSlug, code),
      queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey }),
    ])
}

/**
 * A seat's Check-in time in the Event's time zone with Undo while the seat is active, or Check
 * in while the Event admits Check-ins, with the refusal of the last attempt. Every Member checks
 * seats in; `canCancel` adds Cancel to an active seat not checked in.
 */
function SeatActions({
  orgSlug,
  code,
  timeZone,
  attendee,
  checkInOpen,
  canCancel,
}: {
  orgSlug: string
  code: string
  timeZone: string
  attendee: Attendee
  checkInOpen: boolean
  canCancel: boolean
}) {
  const name = attendeeName(attendee)
  const refresh = useRefreshSeats(orgSlug, code)
  const checkIn = useMutation(orpc.event.checkIn.mutationOptions({ onSettled: refresh }))
  const undo = useMutation(orpc.event.undoCheckIn.mutationOptions({ onSettled: refresh }))
  const input = { orgSlug, code, registrationId: attendee.id, version: attendee.version }
  const { checkedInAt, status } = attendee
  const active = status === 'active'
  const pending = checkIn.isPending || undo.isPending
  const failed = errorMessage(checkIn.error ?? undo.error)

  return (
    <div className="flex max-w-48 flex-col items-start gap-2 text-sm whitespace-normal">
      {checkedInAt ? (
        <div>
          <p>{m.attendees_checked_in_at({ time: formatInZone(checkedInAt, timeZone) })}</p>
          {checkIn.data?.alreadyCheckedIn ? (
            <p className="text-muted-foreground">{m.attendees_already_checked_in()}</p>
          ) : null}
          {canCancel && active ? (
            <p className="text-muted-foreground">{m.attendees_checked_in()}</p>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 whitespace-nowrap">
        {checkedInAt && active ? (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            aria-label={m.attendees_undo_check_in_label({ name })}
            onClick={() => {
              checkIn.reset()
              undo.mutate(input)
            }}
          >
            {m.attendees_undo_check_in()}
          </Button>
        ) : null}
        {!checkedInAt && active && checkInOpen ? (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            aria-label={m.attendees_check_in_label({ name })}
            onClick={() => {
              undo.reset()
              checkIn.mutate(input)
            }}
          >
            {m.attendees_check_in()}
          </Button>
        ) : null}
        {canCancel && !checkedInAt && canCancelAttendee(status) ? (
          <CancelAttendee orgSlug={orgSlug} code={code} attendee={attendee} />
        ) : null}
      </div>
      {failed ? (
        <Alert variant="destructive">
          <AlertDescription>{failed}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

/**
 * Cancels one attendee's Registration once the organizer confirms, saying whom it emails:
 * the Attendee of a named ticket, else its Buyer. For a paid one the confirm says to refund
 * in Stripe and links to the payment there.
 */
function CancelAttendee({
  orgSlug,
  code,
  attendee,
}: {
  orgSlug: string
  code: string
  attendee: Attendee
}) {
  const name = attendeeName(attendee)
  const queryClient = useQueryClient()
  const cancel = useMutation(
    orpc.event.cancelAttendeeRegistration.mutationOptions({
      // On failure too: the list may be stale, e.g. the attendee already cancelled.
      onSettled: () =>
        Promise.all([
          invalidateEventSeats(queryClient, orgSlug, code),
          queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey }),
          queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey }),
        ]),
    }),
  )

  return (
    <ConfirmCancel
      trigger={
        <Button variant="outline" size="sm" aria-label={m.attendees_cancel_label({ name })}>
          {m.attendees_cancel()}
        </Button>
      }
      title={m.attendees_cancel_title({ name })}
      description={[
        attendee.email
          ? m.attendees_cancel_description({ name, email: attendee.email })
          : attendee.buyer
            ? m.attendees_cancel_buyer(attendee.buyer)
            : null,
        attendee.priceCents > 0 ? m.attendees_cancel_refund({ name }) : m.attendees_cancel_free(),
      ].filter((paragraph) => paragraph !== null)}
      keepLabel={m.attendees_cancel_keep()}
      confirmLabel={m.attendees_cancel_confirm()}
      pendingLabel={m.attendees_cancelling()}
      mutation={cancel}
      onConfirm={(close) =>
        cancel.mutate({ orgSlug, code, registrationId: attendee.id }, { onSuccess: close })
      }
    >
      {attendee.paymentUrl ? (
        <a
          href={attendee.paymentUrl}
          target="_blank"
          rel="noreferrer"
          className="text-sm underline"
        >
          {m.attendees_cancel_open_payment()}
        </a>
      ) : null}
    </ConfirmCancel>
  )
}
