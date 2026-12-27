import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { TicketType } from '@venuta/core'
import {
  discountedPrice,
  parseMoney,
  parsePercentage,
  promoCodeInput,
  promoCodeLimits,
} from '@venuta/core/rules'
import { type ReactNode, useState } from 'react'
import { Temporal } from 'temporal-polyfill'
import { CheckedForm } from '#/components/checked-form'
import { ChoiceField } from '#/components/choice-field'
import { DateTimeField, dateMistake, timeMistake } from '#/components/date-time-field'
import { FieldError, TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { fieldProps, pickerProps, textFieldProps } from '#/lib/form-field'
import { blankOr, checkedBy, issuesByField } from '#/lib/form-issues'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { cityOf } from '#/lib/time-zones'
import { cacheAddedPromoCode, type Event, ticketTypesQuery } from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import { type PromoCodeFormInput, promoCodeFormInput } from '#/modules/event/promo-code-input'
import { promoCodeLink } from '#/modules/event/promo-code-link'
import { timeProblems } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** Adds a promo code to the Event, in a dialog that `trigger` opens. */
export function AddPromoCode({
  orgSlug,
  event,
  trigger,
}: {
  orgSlug: string
  event: Event
  trigger: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const code = event.shortCode
  const add = useMutation(
    orpc.event.addPromoCode.mutationOptions({
      onSuccess: (added) => {
        cacheAddedPromoCode(queryClient, orgSlug, code, added)
        setOpen(false)
      },
      // Awaited, so the refusal shows together with the current Ticket Types.
      onError: (error) =>
        isCode(error, 'TICKET_TYPE_NOT_ON_EVENT')
          ? queryClient.invalidateQueries({ queryKey: ticketTypesQuery(orgSlug, code).queryKey })
          : undefined,
    }),
  )
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        add.reset()
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        pending={add.isPending}
        aria-describedby={undefined}
        className="max-h-[95dvh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{m.promo_codes_add_title()}</DialogTitle>
        </DialogHeader>
        <PromoCodeForm
          orgSlug={orgSlug}
          event={event}
          pending={add.isPending}
          error={errorMessage(add.error)}
          onSave={(promoCode) => add.mutate({ orgSlug, code, promoCode })}
        />
      </DialogContent>
    </Dialog>
  )
}

const defaultValues = {
  code: '',
  discountKind: 'percentage' as 'none' | 'percentage' | 'amount',
  percentage: '',
  amount: '',
  /** The ids of the ticked Ticket Types; null until one is unticked, for all of them. */
  ticked: null as string[] | null,
  maxTickets: '',
  /** Dates are `YYYY-MM-DD` and times `HH:mm`, or what was typed while it can't be read. */
  startDate: '',
  startTime: '',
  endDate: '',
  endTime: '',
}

type PromoCodeValues = typeof defaultValues

type TimeField = 'startDate' | 'startTime' | 'endDate' | 'endTime'

/** A number that can't be read becomes NaN, which the schema refuses. */
function discountOf({ discountKind, percentage, amount }: PromoCodeValues) {
  switch (discountKind) {
    case 'none':
      return null
    case 'percentage':
      return { kind: discountKind, bp: parsePercentage(percentage) ?? Number.NaN }
    case 'amount':
      return { kind: discountKind, cents: parseMoney(amount) ?? Number.NaN }
  }
}

const wallClockOf = (date: string, time: string) =>
  date.trim() || time.trim() ? `${date}T${time}` : null

/** The server's input for `values`. With all of `ticketTypes` ticked, the code also covers later ones. */
function toInput(values: PromoCodeValues, ticketTypes: TicketType[], timeZone: string) {
  const { ticked, maxTickets } = values
  const ids = ticketTypes.map(({ id }) => id)
  const covered = ids.filter((id) => !ticked || ticked.includes(id))
  return {
    code: values.code,
    discount: discountOf(values),
    ticketTypeIds: covered.length === ids.length ? null : covered,
    maxTickets: maxTickets.trim() ? Number(maxTickets) : null,
    startsAt: wallClockOf(values.startDate, values.startTime),
    endsAt: wallClockOf(values.endDate, values.endTime),
    timeZone,
  } satisfies PromoCodeFormInput
}

/** The field that shows an issue at each path of the server's input. */
const fieldAtPath = {
  code: 'code',
  'discount.bp': 'percentage',
  'discount.cents': 'amount',
  ticketTypeIds: 'ticked',
  maxTickets: 'maxTickets',
} as const

const invalidMessage = {
  code: blankOr(m.promo_codes_code_missing, m.promo_codes_code_invalid),
  percentage: blankOr(m.promo_codes_percentage_missing, m.promo_codes_percentage_invalid),
  amount: blankOr(m.promo_codes_amount_missing, m.promo_codes_amount_invalid),
  ticked: () => m.promo_codes_ticket_types_missing(),
  maxTickets: () => m.promo_codes_max_tickets_invalid(),
}

/** What is wrong with a date and time of which both or neither are filled in. */
function momentErrors(date: string, time: string, dateMissing: string) {
  if (!wallClockOf(date, time)) return { date: null, time: null }
  return {
    date: date.trim() ? dateMistake(date) : dateMissing,
    time: time.trim() ? timeMistake(time) : m.time_missing(),
  }
}

/** What is wrong with the start and end. An error about a time as a whole marks its date too. */
function timeErrors(
  values: PromoCodeValues,
  { startsAt, endsAt, timeZone }: PromoCodeFormInput,
): Partial<Record<TimeField, string | null>> {
  const problems = timeProblems({ startsAt: startsAt ?? '', endsAt: endsAt ?? '', timeZone })
  const start = momentErrors(values.startDate, values.startTime, m.events_starts_at_missing())
  const end = momentErrors(values.endDate, values.endTime, m.events_ends_at_missing())
  return {
    startDate: problems.startsAt ?? start.date,
    startTime: problems.startsAt ?? start.time,
    endDate: problems.endsAt ?? end.date,
    endTime: problems.endsAt ?? end.time,
  }
}

/** Checks the form as the server will, so each field shows its own error before a round trip. */
function checkPromoCode(values: PromoCodeValues, input: PromoCodeFormInput) {
  const { error } = promoCodeFormInput.safeParse(input)
  if (!error) return undefined
  const { fields } = issuesByField(error.issues, fieldAtPath, invalidMessage, values)
  // timeErrors says what is wrong with the times, even while another field is invalid.
  return { fields: { ...fields, ...timeErrors(values, input) } }
}

function PromoCodeForm({
  orgSlug,
  event,
  pending,
  error,
  onSave,
}: {
  orgSlug: string
  event: Event
  pending: boolean
  error: string | null
  onSave: (input: PromoCodeFormInput) => void
}) {
  const { data: ticketTypes } = useSuspenseQuery(ticketTypesQuery(orgSlug, event.shortCode))
  const inputOf = (values: PromoCodeValues) => toInput(values, ticketTypes, event.timeZone)
  const form = useForm({
    defaultValues,
    ...checkedBy((values: PromoCodeValues) => checkPromoCode(values, inputOf(values))),
    onSubmit: ({ value }) => onSave(inputOf(value)),
  })

  return (
    <CheckedForm form={form}>
      <form.Field name="code">
        {(field) => {
          const { data: code } = promoCodeInput.shape.code.safeParse(field.state.value)
          return (
            <TextField
              {...textFieldProps(field)}
              label={m.promo_codes_field_code()}
              hint={
                code ? (
                  <span className="wrap-anywhere">{promoCodeLink(event, code)}</span>
                ) : (
                  m.promo_codes_field_code_hint()
                )
              }
              maxLength={promoCodeLimits.code}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
            />
          )
        }}
      </form.Field>
      <form.Field name="discountKind">
        {(field) => (
          <ChoiceField
            {...pickerProps(field)}
            label={m.promo_codes_field_discount()}
            choices={[
              { value: 'none', label: m.promo_codes_discount_none() },
              { value: 'percentage', label: m.promo_codes_discount_percentage() },
              { value: 'amount', label: m.promo_codes_discount_amount() },
            ]}
          />
        )}
      </form.Field>
      <form.Subscribe selector={(state) => state.values.discountKind}>
        {(kind) =>
          kind === 'none' ? null : (
            <form.Field key={kind} name={kind}>
              {(field) => (
                <TextField
                  {...textFieldProps(field)}
                  label={
                    kind === 'percentage'
                      ? m.promo_codes_field_percentage()
                      : m.promo_codes_field_amount({ currency: event.currency })
                  }
                  inputMode="decimal"
                  autoComplete="off"
                  required
                />
              )}
            </form.Field>
          )
        }
      </form.Subscribe>
      <form.Subscribe selector={(state) => state.values}>
        {(values) => {
          const { data: discount = null } = promoCodeInput.shape.discount.safeParse(
            discountOf(values),
          )
          return (
            <form.Field name="ticked">
              {(field) => (
                <TicketTypesField
                  {...fieldProps(field)}
                  ticketTypes={ticketTypes}
                  ticked={field.state.value}
                  priceOf={({ priceCents }, covered) => {
                    if (priceCents === 0) return null
                    const before = priceLabel(priceCents, event.currency)
                    if (!covered || !discount) return before
                    const after = priceLabel(discountedPrice(priceCents, discount), event.currency)
                    return m.promo_codes_price_change({ before, after })
                  }}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
          )
        }}
      </form.Subscribe>
      <form.Field name="maxTickets">
        {(field) => (
          // Not a number input: it reads as blank, so as no limit, while it holds anything else.
          <TextField
            {...textFieldProps(field)}
            label={m.promo_codes_field_max_tickets()}
            inputMode="numeric"
            autoComplete="off"
          />
        )}
      </form.Field>
      <form.Subscribe
        selector={({ values: { startDate, endDate } }) => ({ start: startDate, end: endDate })}
      >
        {(range) => {
          const shared = {
            range,
            today: Temporal.Now.plainDateISO(event.timeZone),
            hint: m.promo_codes_time_zone({ city: cityOf(event.timeZone) }),
          }
          return (
            <div className="space-y-4">
              <form.Field name="startDate">
                {(date) => (
                  <form.Field name="startTime">
                    {(time) => (
                      <DateTimeField
                        {...shared}
                        label={m.promo_codes_field_starts_at()}
                        timeLabel={m.events_field_start_time()}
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
                        label={m.promo_codes_field_ends_at()}
                        timeLabel={m.events_field_end_time()}
                        date={pickerProps(date)}
                        time={pickerProps(time)}
                        min={range.start || shared.today.toString()}
                      />
                    )}
                  </form.Field>
                )}
              </form.Field>
            </div>
          )
        }}
      </form.Subscribe>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" pending={pending}>
            {m.promo_codes_cancel()}
          </Button>
        </DialogClose>
        <Button type="submit" working={pending}>
          {pending ? m.events_saving() : m.promo_codes_add()}
        </Button>
      </DialogFooter>
    </CheckedForm>
  )
}

/** Which Ticket Types the code covers, all of them while `ticked` is null, each with what `priceOf` says beside it. */
function TicketTypesField({
  name,
  error,
  ticketTypes,
  ticked,
  priceOf,
  onChange,
}: {
  name: string
  error: string | null
  ticketTypes: TicketType[]
  ticked: string[] | null
  priceOf: (ticketType: TicketType, covered: boolean) => string | null
  onChange: (ticked: string[]) => void
}) {
  const errorId = `${name}-error`
  const covered = ticked ?? ticketTypes.map(({ id }) => id)
  return (
    <fieldset className="min-w-0" aria-describedby={error ? errorId : undefined}>
      <legend className="text-sm leading-tight font-semibold">
        {m.promo_codes_field_ticket_types()}
      </legend>
      {ticketTypes.map((ticketType) => {
        const { id } = ticketType
        const isCovered = covered.includes(id)
        const price = priceOf(ticketType, isCovered)
        return (
          <label key={id} className="flex min-h-9 items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={isCovered}
              aria-invalid={error ? true : undefined}
              onChange={({ target }) =>
                onChange(target.checked ? [...covered, id] : covered.filter((each) => each !== id))
              }
            />
            <span className="min-w-0 wrap-anywhere">
              {ticketType.name}
              {price ? <span className="text-muted-foreground"> {price}</span> : null}
            </span>
          </label>
        )
      })}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </fieldset>
  )
}
