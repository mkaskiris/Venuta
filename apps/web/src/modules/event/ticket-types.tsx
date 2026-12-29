import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { TicketType } from '@venuta/core'
import {
  amountText,
  dayOfDate,
  daysOfEvent,
  nextTicketLook,
  parseMoney,
  parsePercentage,
  percentageText,
  sessionDate,
  type TicketLook,
  ticketLooks,
  ticketTypeLimits,
} from '@venuta/core/rules'
import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { Temporal } from 'temporal-polyfill'
import { CheckedForm } from '#/components/checked-form'
import { ConfirmCancelDialog } from '#/components/confirm-cancel'
import { DateTimeField } from '#/components/date-time-field'
import { ReloadAlert } from '#/components/reload-alert'
import { FieldError, TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CapacityBar } from '#/components/ui/capacity-bar'
import {
  Card,
  CardAction,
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
import { Menu, MenuItem } from '#/components/ui/menu'
import { StatusText } from '#/components/ui/status-text'
import { fieldProps, pickerProps, textFieldProps } from '#/lib/form-field'
import { blankOr, checkedBy, issuesByField } from '#/lib/form-issues'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { cityOf } from '#/lib/time-zones'
import { useKeptRow } from '#/lib/use-kept-row'
import { cacheTicketTypes, type Event, ticketTypesQuery } from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import { SmallTicket, Ticket, TicketSwatch } from '#/modules/event/ticket'
import { dayList } from '#/modules/event/ticket-date'
import { type TicketTypeFormInput, ticketTypeFormInput } from '#/modules/event/ticket-type-input'
import { type Times, timeErrors, timesOf, wallClocksOf } from '#/modules/event/time-errors'
import { formatDay, formatInZone } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/**
 * An Event's Ticket Types. Every Member sees them; owners and admins add, edit and delete them
 * unless `readOnly` says why not.
 */
export function TicketTypes({
  orgSlug,
  event,
  readOnly,
}: {
  orgSlug: string
  event: Event
  readOnly: string | null
}) {
  const { data: latest } = useSuspenseQuery(ticketTypesQuery(orgSlug, event.shortCode))
  const { rows: ticketTypes, keep } = useKeptRow(latest)
  const nextLook = nextTicketLook(latest.map(({ look }) => look))

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.ticket_types_title()}</CardTitle>
        <CardDescription>{readOnly ?? m.ticket_types_description()}</CardDescription>
        {readOnly ? null : (
          <CardAction>
            <TicketTypeDialog
              orgSlug={orgSlug}
              event={event}
              nextLook={nextLook}
              trigger={
                <Button>
                  <Plus aria-hidden />
                  {m.ticket_types_add()}
                </Button>
              }
            />
          </CardAction>
        )}
      </CardHeader>
      <CardRows>
        {ticketTypes.map((ticketType) => (
          <li key={ticketType.id}>
            <CardRow className="flex-wrap">
              <SmallTicket look={ticketType.look} />
              <div className="min-w-0 flex-1 text-sm wrap-anywhere">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <p className="font-semibold">{ticketType.name}</p>
                  <StatusText variant={salesStatus(ticketType, event)} />
                </div>
                <p className="text-muted-foreground">
                  {priceLabel(ticketType.priceCents, event.currency)}
                  {ticketType.priceCents > 0
                    ? ` · ${m.ticket_types_vat({ rate: percentageText(ticketType.vatRateBp) })}`
                    : null}
                </p>
                {ticketType.days ? <p>{dayList(ticketType.days, event)}</p> : null}
                <SalesPeriod ticketType={ticketType} timeZone={event.timeZone} />
              </div>
              <div className="order-last w-full space-y-1.5 text-sm sm:order-none sm:w-52">
                <p className="tabular-nums">
                  {ticketType.capacity === null
                    ? m.ticket_types_taken({ taken: ticketType.registeredCount })
                    : m.ticket_types_taken_of({
                        taken: ticketType.registeredCount,
                        capacity: ticketType.capacity,
                      })}
                </p>
                {ticketType.capacity === null ? null : (
                  <CapacityBar taken={ticketType.registeredCount} capacity={ticketType.capacity} />
                )}
              </div>
              {readOnly ? null : (
                <div className="flex items-center gap-1">
                  <TicketTypeDialog
                    orgSlug={orgSlug}
                    event={event}
                    nextLook={nextLook}
                    ticketType={ticketType}
                    onOpenChange={(open) => keep(open ? ticketType : null)}
                    trigger={<Button variant="outline">{m.ticket_types_edit()}</Button>}
                  />
                  <TicketTypeMenu orgSlug={orgSlug} event={event} ticketType={ticketType} />
                </div>
              )}
            </CardRow>
          </li>
        ))}
      </CardRows>
    </Card>
  )
}

/** Nothing is on sale while the Event is a Draft, nor once it is Cancelled. */
function salesStatus({ sales }: TicketType, { status }: Event) {
  if (sales.state === 'ended' || status === 'cancelled') return 'sales_ended'
  return sales.state === 'scheduled' || status === 'draft' ? 'not_on_sale_yet' : 'on_sale'
}

function SalesPeriod({
  ticketType: { salesStartAt, salesEndAt },
  timeZone,
}: {
  ticketType: TicketType
  timeZone: string
}) {
  const start = salesStartAt && formatInZone(salesStartAt, timeZone)
  const end = salesEndAt && formatInZone(salesEndAt, timeZone)
  if (!start && !end) return null
  return (
    <p className="text-muted-foreground">
      {start && end
        ? m.ticket_types_sales_from_until({ start, end })
        : start
          ? m.ticket_types_sales_from({ start })
          : end && m.ticket_types_sales_until({ end })}
    </p>
  )
}

/** Adds a Ticket Type, or edits `ticketType`, in a dialog. */
function TicketTypeDialog({
  orgSlug,
  event,
  nextLook,
  ticketType,
  trigger,
  onOpenChange,
}: {
  orgSlug: string
  event: Event
  /** The look Venuta gives a Ticket Type added now. */
  nextLook: TicketLook
  ticketType?: TicketType
  trigger: ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const show = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  // The copy the form edits. A background refetch mustn't replace what is being typed.
  const [loaded, setLoaded] = useState(ticketType)
  const queryClient = useQueryClient()
  const code = event.shortCode
  const onSaved = (saved: TicketType) => {
    cacheTicketTypes(queryClient, orgSlug, code, (cached) =>
      ticketType ? cached.map((each) => (each.id === saved.id ? saved : each)) : [...cached, saved],
    )
    show(false)
  }
  const add = useMutation(orpc.event.addTicketType.mutationOptions({ onSuccess: onSaved }))
  const update = useMutation(orpc.event.updateTicketType.mutationOptions({ onSuccess: onSaved }))
  const save = loaded ? update : add
  const outdated = isCode(update.error, 'TICKET_TYPE_CONFLICT')
    ? m.ticket_types_conflict()
    : isCode(update.error, 'NOT_FOUND')
      ? m.ticket_types_gone()
      : null
  // Held here, not in the alert, so the dialog can't close while it runs.
  const reload = useMutation({
    mutationFn: () => queryClient.fetchQuery({ ...ticketTypesQuery(orgSlug, code), staleTime: 0 }),
    onSuccess: (ticketTypes) => {
      update.reset()
      const latest = ticketTypes.find(({ id }) => id === loaded?.id)
      if (!latest) return show(false)
      setLoaded(latest)
    },
  })
  const busy = save.isPending || reload.isPending

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        save.reset()
        setLoaded(ticketType)
        show(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent pending={busy} className="max-h-[95dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {loaded ? m.ticket_types_edit_title({ name: loaded.name }) : m.ticket_types_add_title()}
          </DialogTitle>
        </DialogHeader>
        <TicketTypeForm
          key={loaded?.version}
          orgSlug={orgSlug}
          event={event}
          nextLook={nextLook}
          ticketType={loaded}
          pending={save.isPending}
          error={outdated ? null : errorMessage(save.error)}
          onSave={(input) => {
            if (loaded) {
              const { id: ticketTypeId, version } = loaded
              update.mutate({ orgSlug, code, ticketTypeId, version, ticketType: input })
            } else add.mutate({ orgSlug, code, ticketType: input })
          }}
        />
        <DialogMessage>
          {outdated ? (
            <ReloadAlert message={outdated} onReload={() => reload.mutateAsync()} />
          ) : null}
        </DialogMessage>
      </DialogContent>
    </Dialog>
  )
}

type TicketTypeValues = Times & {
  name: string
  ticketDescription: string
  price: string
  vatRate: string
  capacity: string
  /** Undefined while Venuta picks it. */
  look: TicketLook | undefined
  dates: string[] | null
}

type FieldName = Exclude<keyof TicketTypeValues, 'look' | keyof Times>

/** The form's strings as the server's input; a field that doesn't parse becomes NaN, which the schema refuses. */
function toInput(values: TicketTypeValues, timeZone: string) {
  const { startsAt, endsAt } = wallClocksOf(values)
  return {
    name: values.name,
    description: values.ticketDescription,
    priceCents: parseMoney(values.price) ?? Number.NaN,
    vatRateBp: parsePercentage(values.vatRate) ?? Number.NaN,
    capacity: values.capacity.trim() ? Number(values.capacity) : null,
    look: values.look,
    dates: values.dates,
    salesStartAt: startsAt,
    salesEndAt: endsAt,
    timeZone,
  } satisfies TicketTypeFormInput
}

/** The field that shows an issue at each path of the server's input. */
const fieldAtPath: Partial<Record<string, FieldName>> = {
  name: 'name',
  description: 'ticketDescription',
  priceCents: 'price',
  vatRateBp: 'vatRate',
  capacity: 'capacity',
  dates: 'dates',
}

const invalidMessage = {
  name: m.ticket_types_name_invalid,
  ticketDescription: m.ticket_types_description_invalid,
  price: blankOr(m.ticket_types_price_missing, m.ticket_types_price_invalid),
  vatRate: blankOr(m.ticket_types_vat_rate_missing, m.ticket_types_vat_rate_invalid),
  capacity: m.events_capacity_invalid,
  dates: () => m.ticket_types_days_missing(),
} satisfies { [Field in FieldName]: (value: TicketTypeValues[Field]) => string }

/** Checks the form as the server will, so each field shows its own error before a round trip. */
function checkTicketType(values: TicketTypeValues, timeZone: string) {
  const { error } = ticketTypeFormInput.safeParse(toInput(values, timeZone))
  if (!error) return undefined
  const { fields } = issuesByField(error.issues, fieldAtPath, invalidMessage, values)
  // timeErrors says what is wrong with the times, even while another field is invalid.
  const times = timeErrors(values, timeZone, { optional: true, mayHaveEnded: true })
  return { fields: { ...fields, ...times } }
}

const lookNames: Record<TicketLook, () => string> = {
  aurora: m.ticket_types_look_aurora,
  gold: m.ticket_types_look_gold,
  frost: m.ticket_types_look_frost,
  ember: m.ticket_types_look_ember,
  violet: m.ticket_types_look_violet,
}

function TicketTypeForm({
  orgSlug,
  event,
  nextLook,
  ticketType,
  pending,
  error,
  onSave,
}: {
  orgSlug: string
  event: Event
  nextLook: TicketLook
  ticketType: TicketType | undefined
  pending: boolean
  error: string | null
  onSave: (input: TicketTypeFormInput) => void
}) {
  // The Event the times and dates were read in. A refetch mustn't change what they mean.
  const [opened] = useState(event)
  const { timeZone } = opened
  const heldDates = ticketType?.days?.map((day) => sessionDate(opened, day)) ?? null
  const eventDates = daysOfEvent(opened).map((day) => sessionDate(opened, day))
  // Shortening the Event can leave some outside it.
  const pastDates = heldDates?.filter((date) => !eventDates.includes(date)) ?? []
  const stranded = !!heldDates && pastDates.length === heldDates.length
  const { data: org } = useSuspenseQuery(orpc.org.get.queryOptions({ input: { orgSlug } }))
  const defaultValues: TicketTypeValues = {
    name: ticketType?.name ?? '',
    ticketDescription: ticketType?.description ?? '',
    price: ticketType ? amountText(ticketType.priceCents) : '',
    vatRate: ticketType ? percentageText(ticketType.vatRateBp) : '0',
    capacity: ticketType?.capacity == null ? '' : String(ticketType.capacity),
    look: ticketType?.look,
    dates: heldDates,
    ...timesOf(ticketType?.salesStartAt ?? null, ticketType?.salesEndAt ?? null, timeZone),
  }
  const form = useForm({
    defaultValues,
    ...checkedBy((values: TicketTypeValues) => checkTicketType(values, timeZone)),
    onSubmit: ({ value }) => onSave(toInput(value, timeZone)),
  })

  return (
    <CheckedForm form={form}>
      <form.Field name="name">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.ticket_types_field_name()}
            maxLength={ticketTypeLimits.name}
            required
          />
        )}
      </form.Field>
      <form.Field name="ticketDescription">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.events_field_description()}
            maxLength={ticketTypeLimits.description}
          />
        )}
      </form.Field>
      <form.Field name="price">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.ticket_types_field_price({ currency: event.currency })}
            hint={m.ticket_types_field_price_hint()}
            inputMode="decimal"
            required
          />
        )}
      </form.Field>
      <form.Field name="vatRate">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.ticket_types_field_vat_rate()}
            hint={m.ticket_types_field_vat_rate_hint()}
            inputMode="decimal"
            required
          />
        )}
      </form.Field>
      <form.Field name="capacity">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.events_field_capacity()}
            hint={m.events_field_capacity_hint()}
            type="number"
            inputMode="numeric"
            min={1}
            max={ticketTypeLimits.capacity}
            step={1}
          />
        )}
      </form.Field>
      {eventDates.length > 1 || stranded ? (
        <form.Field name="dates">
          {(field) => (
            <AdmitsField
              {...fieldProps(field)}
              dates={eventDates}
              pastDates={pastDates}
              admitted={field.state.value}
              fixed={ticketType?.hasRegistrations ? { dates: heldDates } : null}
              onChange={field.handleChange}
            />
          )}
        </form.Field>
      ) : null}
      <form.Subscribe
        selector={({ values: { startDate, endDate } }) => ({ start: startDate, end: endDate })}
      >
        {(range) => {
          const city = cityOf(timeZone)
          const shared = { range, today: Temporal.Now.plainDateISO(timeZone) }
          return (
            <>
              <form.Field name="startDate">
                {(date) => (
                  <form.Field name="startTime">
                    {(time) => (
                      <DateTimeField
                        {...shared}
                        label={m.ticket_types_field_sales_start()}
                        timeLabel={m.events_field_start_time()}
                        hint={m.ticket_types_field_sales_start_hint({ city })}
                        date={pickerProps(date)}
                        time={pickerProps(time)}
                      />
                    )}
                  </form.Field>
                )}
              </form.Field>
              <form.Field name="endDate">
                {(date) => (
                  <form.Field name="endTime">
                    {(time) => (
                      <DateTimeField
                        {...shared}
                        label={m.ticket_types_field_sales_end()}
                        timeLabel={m.events_field_end_time()}
                        hint={m.ticket_types_field_sales_end_hint({ city })}
                        date={pickerProps(date)}
                        time={pickerProps(time)}
                        {...(range.start ? { min: range.start } : {})}
                      />
                    )}
                  </form.Field>
                )}
              </form.Field>
            </>
          )
        }}
      </form.Subscribe>
      <div className="flex items-start gap-4">
        <form.Field name="look">
          {(field) => (
            <fieldset className="min-w-0 flex-1">
              <legend className="mb-1 text-sm font-semibold">{m.ticket_types_field_look()}</legend>
              {ticketLooks.map((look) => (
                <label key={look} className="flex min-h-11 items-center gap-3 text-sm">
                  <input
                    type="radio"
                    name={field.name}
                    value={look}
                    checked={(field.state.value ?? nextLook) === look}
                    onChange={() => field.handleChange(look)}
                  />
                  <TicketSwatch look={look} />
                  {lookNames[look]()}
                </label>
              ))}
            </fieldset>
          )}
        </form.Field>
        <form.Subscribe selector={({ values: { name, look, dates } }) => ({ name, look, dates })}>
          {({ name, look, dates }) => (
            <div aria-hidden="true" className="w-42 shrink-0 sm:w-46">
              <Ticket
                look={look ?? nextLook}
                orgName={org.name}
                ticketType={name}
                days={dates?.length ? dates.map((date) => dayOfDate(opened, date)) : null}
                startsAt={opened.startsAt}
                endsAt={opened.endsAt}
                timeZone={timeZone}
                bannerUrl={event.bannerUrl}
              />
            </div>
          )}
        </form.Subscribe>
      </div>
      <DialogMessage>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </DialogMessage>
      <div className="flex justify-end">
        <Button type="submit" working={pending}>
          {pending ? m.events_saving() : m.ticket_types_save()}
        </Button>
      </div>
    </CheckedForm>
  )
}

/** Picks the whole Event, `admitted` null, or some `dates`. With `fixed` ones, dates can only be added. */
function AdmitsField({
  name,
  error,
  dates,
  pastDates,
  admitted,
  fixed,
  onChange,
}: {
  name: string
  error: string | null
  dates: string[]
  /** Those it is for that the Event no longer has. */
  pastDates: string[]
  admitted: string[] | null
  fixed: { dates: string[] | null } | null
  onChange: (admitted: string[] | null) => void
}) {
  const id = useId()
  // Shortened to one day, the Event leaves only that day to add.
  const oneDay = dates.length === 1
  const choice = (kind: 'event' | 'days', label: string) => (
    <label className="flex min-h-9 items-center gap-2.5 text-sm">
      <input
        type="radio"
        name={name}
        checked={(admitted === null) === (kind === 'event')}
        disabled={fixed !== null}
        onChange={() => onChange(kind === 'event' ? null : [])}
      />
      {label}
    </label>
  )
  return (
    <fieldset
      className="min-w-0"
      aria-describedby={
        [fixed && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
      }
    >
      <legend className="text-sm leading-tight font-semibold">
        {m.ticket_types_field_admits()}
      </legend>
      {oneDay ? null : (
        <>
          {choice('event', m.ticket_types_admits_event())}
          {choice('days', m.ticket_types_admits_days())}
        </>
      )}
      {admitted ? (
        <div className="flex max-h-48 flex-wrap gap-x-5 overflow-y-auto pl-7">
          {[...dates, ...pastDates].map((date) => (
            <label key={date} className="flex min-h-9 items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={admitted.includes(date)}
                disabled={fixed?.dates?.includes(date) || (oneDay && pastDates.includes(date))}
                aria-invalid={error ? true : undefined}
                onChange={({ target }) =>
                  onChange(
                    target.checked
                      ? [...admitted, date].sort()
                      : admitted.filter((each) => each !== date),
                  )
                }
              />
              {pastDates.includes(date)
                ? m.ticket_types_day_removed({ date: formatDay(date, 'short') })
                : formatDay(date, 'short')}
            </label>
          ))}
        </div>
      ) : null}
      {fixed ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {fixed.dates ? m.ticket_types_days_fixed_hint() : m.ticket_types_admits_fixed_hint()}
        </p>
      ) : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </fieldset>
  )
}

/** A Ticket Type's menu, which deletes it once the organizer confirms; the server refuses one with Registrations or the last. */
function TicketTypeMenu({
  orgSlug,
  event,
  ticketType,
}: {
  orgSlug: string
  event: Event
  ticketType: TicketType
}) {
  const queryClient = useQueryClient()
  const remove = useMutation(orpc.event.deleteTicketType.mutationOptions())

  const [confirming, setConfirming] = useState(false)

  return (
    <>
      <Menu label={m.menu_label({ name: ticketType.name })}>
        <MenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <Trash2 aria-hidden />
          {m.ticket_types_delete()}
        </MenuItem>
      </Menu>
      <ConfirmCancelDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={m.ticket_types_delete_title({ name: ticketType.name })}
        description={[m.ticket_types_delete_description()]}
        keepLabel={m.ticket_types_delete_keep()}
        confirmLabel={m.ticket_types_delete()}
        pendingLabel={m.ticket_types_deleting()}
        mutation={remove}
        onConfirm={(close) =>
          remove.mutate(
            { orgSlug, code: event.shortCode, ticketTypeId: ticketType.id },
            {
              onSuccess: () => {
                cacheTicketTypes(queryClient, orgSlug, event.shortCode, (cached) =>
                  cached.filter((each) => each.id !== ticketType.id),
                )
                close()
              },
            },
          )
        }
      />
    </>
  )
}
