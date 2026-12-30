import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import type { Attendee, Session } from '@venuta/core'
import { type AttendanceFilter, attendanceFilters, searchLimits } from '@venuta/core/rules'
import { Check, Pencil, X } from 'lucide-react'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import { ConfirmCancelDialog } from '#/components/confirm-cancel'
import { CardLoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import { Menu, MenuItem } from '#/components/ui/menu'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { SearchInput } from '#/components/ui/search-input'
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
import { AttendeeTicket } from '#/modules/event/attendee-ticket'
import {
  listedSessions,
  sessionAttendance,
  sessionOption,
  sessionWhen,
} from '#/modules/event/door-sessions'
import {
  type Event,
  eventAttendanceQuery,
  eventRegistrationsQuery,
  livePolling,
  publishedEventQuery,
  questionsQuery,
  refreshSeats,
  sessionsQuery,
  ticketTypesQuery,
} from '#/modules/event/event.queries'
import { sections } from '#/modules/event/event-sections'
import { checkInOpen, closedNotice } from '#/modules/event/event-writer'
import { priceLabel } from '#/modules/event/price'
import { TicketSwatch } from '#/modules/event/ticket'
import { TicketScanner } from '#/modules/event/ticket-scanner'
import { AttendeeSessions } from '#/modules/event/ticket-sessions'
import { formatInZone } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

const features = tableFeatures({})
const column = createColumnHelper<typeof features, Attendee>()
const noAttendees: Attendee[] = []

/** Each column's width in the table, and its place in the row's block on a narrow page. */
const columnLayout: Record<string, { head: string; cell: string }> = {
  name: { head: 'w-[27%]', cell: '' },
  ticketType: { head: 'w-[21%]', cell: 'max-lg:col-start-1' },
  status: { head: 'w-[19%]', cell: 'max-lg:col-start-2 max-lg:row-start-1' },
  registeredAt: { head: 'w-[14%]', cell: 'max-lg:col-start-1' },
  actions: {
    head: 'w-[19%]',
    // A refusal takes the block's full width, below the rest.
    cell: 'max-lg:col-start-2 max-lg:row-span-2 max-lg:row-start-2 max-lg:has-[[role=alert]]:col-span-full max-lg:has-[[role=alert]]:row-start-4',
  },
}

const attendanceLabels = {
  checked_in: () => m.attendees_attendance_checked_in(),
  not_checked_in: () => m.attendees_attendance_not_checked_in(),
} satisfies Record<AttendanceFilter, () => string>

type OpenedTicket = {
  attendee: Attendee
  view: 'details' | 'edit' | 'sessions'
  open: boolean
  opening: number
}

/**
 * The Event's Registrations, newest first, each with its Ticket Type, its Buyer unless they
 * hold it, its status, price and where its payment stands after refunds made in Stripe, with
 * the active count against capacity, how many active seats are checked in, and how many paid
 * Orders still need a refund. Every Member sees it, searches it by Attendee or Buyer, narrows
 * it to the active seats checked in or not, and with `unanswered` to those without an answer to
 * that question while the Event has it, reads what a seat answered when the Event has
 * questions, and checks seats in or undoes their Check-in;
 * owners and admins (`canManage`) correct a seat's details and cancel one until the Event ends, and
 * get the Stripe link of each one needing a refund, and of each invoice whose refund should have a credit note.
 * With `session` it lists who has a place in that Session, and checks them in there instead.
 * Until a new search or filter answers, the last results stay on screen but can't be used.
 */
export function AttendeeList({
  orgSlug,
  event,
  canManage,
  unanswered,
  session,
}: {
  orgSlug: string
  event: Event
  canManage: boolean
  unanswered: string | undefined
  session: Session | undefined
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const searchField = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [attendance, setAttendance] = useState<AttendanceFilter>()
  const searchBox = useSearchBox((text) => show({ search: text, attendance }))
  const registrations = useInfiniteQuery({
    ...eventRegistrationsQuery(orgSlug, event.shortCode, {
      search,
      attendance,
      unanswered,
      sessionId: session?.id,
    }),
    ...livePolling,
  })
  const totals = useQuery({ ...eventAttendanceQuery(orgSlug, event.shortCode), ...livePolling })
  const entranceCount = totals.data ? m.attendees_attendance(totals.data) : null
  const liveCount = session ? sessionAttendance(session) : entranceCount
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
  // The server's answer, so the bar goes with the filter when the question is removed.
  const question = pages?.[0]?.question
  const { shortCode, timeZone, currency } = event
  const canCheckIn = checkInOpen(event)
  const canChange = canManage && !closedNotice(event)
  const { data: questions } = useQuery(questionsQuery(orgSlug, shortCode))
  const asks = Boolean(questions?.length)
  const { data: sessions } = useQuery({
    ...sessionsQuery(orgSlug, shortCode),
    ...(session ? livePolling : {}),
  })
  const listed = listedSessions(event, sessions, session)
  const chooses = Boolean(sessions?.some((each) => each.entry === 'chosen' || each.chosenCount))
  // Not `session` itself: each poll brings a new copy of it.
  const sessionId = session?.id
  const takesCheckIns = session?.entry !== 'open'
  // Outside the table: a refresh can drop the row while its dialog holds what was typed.
  const [ticket, setTicket] = useState<OpenedTicket>()
  const columns = useMemo(() => {
    const openTicket = (attendee: Attendee, view: OpenedTicket['view']) =>
      setTicket((last) => ({ attendee, view, open: true, opening: (last?.opening ?? 0) + 1 }))
    return column.columns([
      column.accessor('name', {
        header: () => m.attendees_attendee(),
        cell: ({ row: { original } }) => (
          <Who attendee={original}>
            <div className="flex flex-wrap gap-x-4">
              {asks ? (
                <OpenLink
                  label={m.attendees_answers_label({ name: attendeeName(original) })}
                  onOpen={() => openTicket(original, 'details')}
                >
                  {m.attendees_answers()}
                </OpenLink>
              ) : null}
              {chooses && original.status === 'active' ? (
                <OpenLink
                  label={m.attendees_sessions_label({ name: attendeeName(original) })}
                  onOpen={() => openTicket(original, 'sessions')}
                >
                  {m.attendees_sessions()}
                </OpenLink>
              ) : null}
            </div>
          </Who>
        ),
      }),
      column.accessor('ticketType', {
        header: () => m.attendees_ticket(),
        cell: ({ row: { original } }) => (
          <div className="flex items-center gap-3">
            <TicketSwatch look={original.look} />
            <div className="min-w-0">
              <p>{original.ticketType}</p>
              <p className="text-muted-foreground">
                <span className="sr-only">{m.attendees_price()} </span>
                {priceLabel(original.priceCents, currency)}
              </p>
            </div>
          </div>
        ),
      }),
      column.accessor('status', {
        header: () => m.attendees_status(),
        cell: ({ row: { original } }) => <Standing attendee={original} currency={currency} />,
      }),
      column.accessor('registeredAt', {
        header: () => m.attendees_registered_at(),
        cell: ({ getValue }) => (
          <p className="text-muted-foreground">
            {/* Where each row is a block, no visible header names the date. */}
            <span className="lg:hidden">{m.attendees_registered_at()} </span>
            {formatInZone(getValue(), timeZone)}
          </p>
        ),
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
            sessionId={sessionId}
            checkInOpen={canCheckIn && takesCheckIns}
            canChange={canChange}
            onEdit={
              asks || row.original.name !== null ? () => openTicket(row.original, 'edit') : null
            }
          />
        ),
      }),
    ])
  }, [
    orgSlug,
    shortCode,
    timeZone,
    currency,
    canChange,
    canCheckIn,
    sessionId,
    takesCheckIns,
    asks,
    chooses,
  ])
  const table = useTable({ features, columns, data, getRowId: (row) => row.id })

  /** A revisited list would otherwise restore every page previously loaded. */
  function startAfresh(filters: Parameters<typeof eventRegistrationsQuery>[2]) {
    const { queryKey } = eventRegistrationsQuery(orgSlug, shortCode, filters)
    void queryClient.resetQueries({ queryKey, exact: true })
  }

  /** Lists who chose the Session with id `next`, or everyone. */
  function list(next: string | undefined) {
    if (next === sessionId) return
    startAfresh({ search, attendance, sessionId: next })
    void navigate({
      to: sections.attendees.to,
      params: { orgSlug, slug: event.slug },
      search: next ? { session: next } : {},
      replace: true,
      resetScroll: false,
    })
  }

  function returnFocus(close: globalThis.Event) {
    if (data.some(({ id }) => id === ticket?.attendee.id)) return
    // The row that opened it is gone, such as after correcting the name searched for.
    close.preventDefault()
    searchField.current?.focus()
  }

  function show(next: { search: string; attendance: AttendanceFilter | undefined }) {
    if (next.search.trim() !== search.trim() || next.attendance !== attendance) {
      startAfresh({ ...next, unanswered, sessionId })
    }
    setSearch(next.search)
    setAttendance(next.attendance)
  }

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">
          <span className="wrap-anywhere">{session ? session.title : m.attendees_title()}</span>
        </CardTitle>
        <CardDescription>
          <div className="flex flex-wrap gap-x-4">
            <p>
              {session
                ? sessionWhen(event, session)
                : event.capacity === null
                  ? m.attendees_count({ registered: event.registeredCount })
                  : m.attendees_count_of({
                      registered: event.registeredCount,
                      capacity: event.capacity,
                    })}
            </p>
            <output>{liveCount}</output>
          </div>
        </CardDescription>
        {canCheckIn ? (
          <CardAction>
            <TicketScanner
              key={event.id}
              orgSlug={orgSlug}
              event={event}
              entranceCount={entranceCount}
              startAt={takesCheckIns ? session : undefined}
              onSearch={(at) => {
                list(at)
                searchField.current?.focus()
              }}
            />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {needsRefundCount > 0 && !session ? (
          <p className="text-sm font-medium">
            {m.attendees_needs_refund_count({ count: needsRefundCount })}
          </p>
        ) : null}
        {failed ? (
          <Alert variant="destructive">
            <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
          </Alert>
        ) : null}
        {question && question.id === unanswered ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-muted px-4 py-2.5 text-sm">
            <p className="min-w-0 font-semibold wrap-anywhere">
              {m.attendees_unanswered({ label: question.label })}
            </p>
            <Link
              to={sections.attendees.to}
              params={{ orgSlug, slug: event.slug }}
              className="shrink-0 underline"
              onClick={() => startAfresh({ search, attendance })}
            >
              {m.attendees_show_everyone()}
            </Link>
          </div>
        ) : null}
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="w-full sm:max-w-96">
            <SearchInput
              ref={searchField}
              aria-label={m.attendees_search()}
              placeholder={m.attendees_search_placeholder()}
              maxLength={searchLimits.text}
              value={searchBox.text}
              onChange={(change) => searchBox.type(change.target.value)}
            />
          </div>
          {listed.length ? (
            <div className="min-w-0 sm:max-w-72">
              <NativeSelect
                fullWidth
                aria-label={m.attendees_session_filter()}
                value={sessionId ?? ''}
                onChange={(change) => list(change.target.value || undefined)}
              >
                <NativeSelectOption value="">{m.attendees_session_everyone()}</NativeSelectOption>
                {listed.map((each) => (
                  <NativeSelectOption key={each.id} value={each.id}>
                    {sessionOption(event, each)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          <div className="shrink-0">
            <NativeSelect
              aria-label={m.attendees_attendance_filter()}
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
        </div>
        {registrations.isPending && !shown ? (
          <p className="text-sm text-muted-foreground">{m.load_more_loading()}</p>
        ) : null}
      </CardContent>
      {/* Outside the inert results, which assistive technology skips. */}
      <p aria-live="polite" className="sr-only">
        {outdated && !failed ? m.attendees_updating() : null}
      </p>
      <div
        inert={outdated}
        // The last row ends at the Card's bottom edge.
        className={`last:-mb-(--card-y) last:overflow-hidden last:rounded-b-lg ${outdated ? 'opacity-50 transition-opacity delay-200' : ''}`}
      >
        {shown && data.length === 0 ? (
          <p className="px-(--card-x) pb-(--card-y) text-sm text-muted-foreground">
            {shown.search
              ? m.attendees_search_empty({ search: shown.search })
              : shown.attendance
                ? m.attendees_attendance_empty()
                : session
                  ? m.attendees_session_empty()
                  : question
                    ? m.attendees_unanswered_empty()
                    : m.attendees_empty()}
          </p>
        ) : null}
        {data.length ? (
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((group) => (
                <TableRow key={group.id}>
                  {group.headers.map((header) => (
                    <TableHead key={header.id} className={columnLayout[header.id]?.head}>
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
                    <TableCell key={cell.id} className={columnLayout[cell.column.id]?.cell}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </div>
      <CardLoadMore query={registrations} />
      {ticket?.view === 'sessions' ? (
        <AttendeeSessions
          key={ticket.opening}
          orgSlug={orgSlug}
          event={event}
          attendee={ticket.attendee}
          canChange={canChange}
          open={ticket.open}
          onClose={() => setTicket({ ...ticket, open: false })}
          onCloseAutoFocus={returnFocus}
        />
      ) : ticket ? (
        <AttendeeTicket
          key={ticket.opening}
          orgSlug={orgSlug}
          code={shortCode}
          attendee={ticket.attendee}
          canEdit={canChange}
          editing={ticket.view === 'edit'}
          open={ticket.open}
          onClose={() => setTicket({ ...ticket, open: false })}
          onCloseAutoFocus={returnFocus}
        />
      ) : null}
    </Card>
  )
}

/** Opens a dialog about an attendee's ticket. */
function OpenLink({
  label,
  onOpen,
  children,
}: {
  label: string
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={label}
      className="text-foreground underline"
      onClick={(click) => {
        // Safari doesn't focus a pressed button, and the dialog returns the focus here.
        click.currentTarget.focus()
        onOpen()
      }}
    >
      {children}
    </button>
  )
}

/** Who the seat is for, how to reach them, and its Buyer unless they hold it. */
function Who({ attendee, children }: { attendee: Attendee; children: ReactNode }) {
  const cancelled = attendee.status === 'cancelled'
  return (
    <>
      <p className={`font-semibold ${cancelled ? 'text-muted-foreground line-through' : ''}`}>
        {attendeeName(attendee)}
      </p>
      {attendee.email ? (
        <p className="text-muted-foreground">
          <span className="sr-only">{m.attendees_email()} </span>
          {attendee.email}
        </p>
      ) : null}
      {attendee.buyer ? (
        <p className="text-muted-foreground">{m.attendees_buyer(attendee.buyer)}</p>
      ) : null}
      {children}
    </>
  )
}

/**
 * A seat's status, whether its Attendee claimed it, and where its payment stands after refunds.
 * Only owners and admins get `paymentUrl` and `invoiceUrl`, so only they see the links.
 */
function Standing({ attendee, currency }: { attendee: Attendee; currency: Event['currency'] }) {
  const name = attendeeName(attendee)
  const { payment, paymentUrl, invoiceUrl, checkCreditNote } = attendee
  const status = attendeeStatus(attendee)
  // The status says Paid already.
  const standing =
    status === 'paid' && payment?.status === 'paid' ? null : paymentLabel(payment, currency)

  return (
    <div className="flex flex-col items-start gap-1 text-muted-foreground max-lg:items-end max-lg:text-right">
      <StatusText variant={status} />
      <p>{'unclaimed' in attendee ? m.attendees_unclaimed() : m.attendees_claimed()}</p>
      {standing ? (
        <p>
          <span className="sr-only">{m.attendees_payment()} </span>
          {standing}
        </p>
      ) : null}
      {payment?.status === 'needs_refund' && paymentUrl ? (
        <a
          href={paymentUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={m.attendees_payment_open_in_stripe_label({ name })}
          className="text-foreground underline"
        >
          {m.attendees_payment_open_in_stripe()}
        </a>
      ) : null}
      {checkCreditNote ? <p>{m.attendees_payment_check_credit_note()}</p> : null}
      {checkCreditNote && invoiceUrl ? (
        <a
          href={invoiceUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={m.attendees_payment_open_invoice_label({ name })}
          className="text-foreground underline"
        >
          {m.attendees_payment_open_invoice()}
        </a>
      ) : null}
    </div>
  )
}

/**
 * A seat's Check-in time, at the Session `sessionId` or else the entrance, in the Event's time zone with Undo while the seat is active, or Check
 * in while the Event admits Check-ins, with the refusal of the last attempt. Every Member checks
 * seats in; `canChange` adds a menu to an active seat not checked in anywhere, with Cancel and,
 * given `onEdit`, Edit details.
 */
function SeatActions({
  orgSlug,
  code,
  timeZone,
  attendee,
  sessionId,
  checkInOpen,
  canChange,
  onEdit,
}: {
  orgSlug: string
  code: string
  timeZone: string
  attendee: Attendee
  sessionId: string | undefined
  checkInOpen: boolean
  canChange: boolean
  onEdit: (() => void) | null
}) {
  const name = attendeeName(attendee)
  const queryClient = useQueryClient()
  const refresh = () => refreshSeats(queryClient, orgSlug, code)
  const checkIn = useMutation(orpc.event.checkIn.mutationOptions({ onSettled: refresh }))
  const undo = useMutation(orpc.event.undoCheckIn.mutationOptions({ onSettled: refresh }))
  const { id: registrationId, version, status, sessionCheckIns } = attendee
  const input = { orgSlug, code, registrationId, version, sessionId }
  const checkedInAt = sessionId ? attendee.checkedInAtSession : attendee.checkedInAt
  const locked = attendee.checkedInAt !== null || sessionCheckIns.length > 0
  const active = status === 'active'
  const pending = checkIn.isPending || undo.isPending
  const failed = errorMessage(checkIn.error ?? undo.error)

  return (
    <div className="flex flex-col items-end gap-2">
      {checkedInAt ? (
        <div className="text-right">
          <p className="font-semibold text-success">
            <Check aria-hidden className="mr-1 inline size-4" />
            {m.attendees_checked_in_at({ time: formatInZone(checkedInAt, timeZone) })}
          </p>
          {checkIn.data?.alreadyCheckedIn ? (
            <p className="text-muted-foreground">{m.attendees_already_checked_in()}</p>
          ) : null}
        </div>
      ) : null}
      {(sessionCheckIns.length && !sessionId) || (canChange && active && locked) ? (
        <div className="text-right wrap-anywhere text-muted-foreground">
          {sessionCheckIns.length && !sessionId ? (
            <p>{m.attendees_checked_in_at_sessions({ titles: sessionCheckIns.join(', ') })}</p>
          ) : null}
          {canChange && active && locked ? <p>{m.attendees_checked_in()}</p> : null}
        </div>
      ) : null}
      <div className="flex items-center gap-1">
        {/* One branch, so React keeps the same button, and with it the focus, when Undo takes over. */}
        {!active ? null : checkedInAt ? (
          <Button
            variant="ghost"
            pending={pending}
            aria-label={m.attendees_undo_check_in_label({ name })}
            onClick={() => {
              checkIn.reset()
              undo.mutate(input)
            }}
          >
            {m.attendees_undo_check_in()}
          </Button>
        ) : checkInOpen ? (
          <Button
            variant="outline"
            pending={pending}
            aria-label={m.attendees_check_in_label({ name })}
            onClick={() => {
              undo.reset()
              checkIn.mutate(input)
            }}
          >
            {m.attendees_check_in()}
          </Button>
        ) : null}
        {canChange && !locked && canCancelAttendee(status) ? (
          <AttendeeMenu orgSlug={orgSlug} code={code} attendee={attendee} onEdit={onEdit} />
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
 * An attendee's menu, which opens their details with `onEdit`, and cancels their Registration once the organizer confirms, saying whom
 * it emails: the Attendee of a named ticket, else its Buyer. For a paid one the confirm says to
 * refund in Stripe and links to the payment there.
 */
function AttendeeMenu({
  orgSlug,
  code,
  attendee,
  onEdit,
}: {
  orgSlug: string
  code: string
  attendee: Attendee
  onEdit: (() => void) | null
}) {
  const name = attendeeName(attendee)
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const cancel = useMutation(
    orpc.event.cancelAttendeeRegistration.mutationOptions({
      // On failure too: the list may be stale, e.g. the attendee already cancelled.
      onSettled: () =>
        Promise.all([
          refreshSeats(queryClient, orgSlug, code),
          queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey }),
          queryClient.invalidateQueries({ queryKey: ticketTypesQuery(orgSlug, code).queryKey }),
        ]),
    }),
  )

  return (
    <>
      <Menu label={m.menu_label({ name })}>
        {onEdit ? (
          <MenuItem onSelect={onEdit}>
            <Pencil aria-hidden />
            {m.attendees_edit_details()}
          </MenuItem>
        ) : null}
        <MenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <X aria-hidden />
          {m.attendees_cancel_confirm()}
        </MenuItem>
      </Menu>
      <ConfirmCancelDialog
        open={confirming}
        onOpenChange={setConfirming}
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
      </ConfirmCancelDialog>
    </>
  )
}
