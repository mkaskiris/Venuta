import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { PromoCode } from '@venuta/core'
import {
  amountText,
  discountedPrice,
  parseMoney,
  parsePercentage,
  percentageText,
  promoCodeInput,
  promoCodeLimits,
} from '@venuta/core/rules'
import { type ReactNode, useState } from 'react'
import { Temporal } from 'temporal-polyfill'
import { CheckedForm } from '#/components/checked-form'
import { ChoiceField } from '#/components/choice-field'
import { DateTimeField } from '#/components/date-time-field'
import { ReloadAlert } from '#/components/reload-alert'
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
import {
  cacheAddedPromoCode,
  cachePromoCodes,
  type Event,
  reloadPromoCode,
  ticketTypesQuery,
} from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import {
  type PromoCodeFormInput,
  promoCodeFormEdit,
  promoCodeFormInput,
} from '#/modules/event/promo-code-input'
import { promoCodeLink } from '#/modules/event/promo-code-link'
import { timeErrors } from '#/modules/event/time-errors'
import { dateAndTime, toWallClock } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** What to say when a write to a promo code was refused because the copy it came from is outdated, or null. */
export function outdatedMessage(error: unknown) {
  if (isCode(error, 'PROMO_CODE_CONFLICT')) return m.promo_codes_conflict()
  if (isCode(error, 'PROMO_CODE_TEXT_FIXED')) return m.promo_codes_text_fixed_error()
  return isCode(error, 'NOT_FOUND') ? m.promo_codes_gone() : null
}

/** Adds a promo code to the Event, or edits `promoCode`, in a dialog that `trigger` opens. */
export function PromoCodeDialog({
  orgSlug,
  event,
  promoCode,
  trigger,
  onOpenChange,
}: {
  orgSlug: string
  event: Event
  promoCode?: PromoCode
  trigger: ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const show = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  // The copy the form edits. A background refetch mustn't replace what is being typed.
  const [loaded, setLoaded] = useState({ promoCode, loads: 0 })
  const queryClient = useQueryClient()
  const code = event.shortCode
  // Awaited, so the refusal shows together with the current Ticket Types.
  const onError = (error: unknown) =>
    isCode(error, 'TICKET_TYPE_NOT_ON_EVENT')
      ? queryClient.invalidateQueries({ queryKey: ticketTypesQuery(orgSlug, code).queryKey })
      : undefined
  const add = useMutation(
    orpc.event.addPromoCode.mutationOptions({
      onSuccess: (added) => {
        cacheAddedPromoCode(queryClient, orgSlug, code, added)
        show(false)
      },
      onError,
    }),
  )
  const update = useMutation(
    orpc.event.updatePromoCode.mutationOptions({
      onSuccess: (saved) => {
        cachePromoCodes(queryClient, orgSlug, code, (cached) =>
          cached.map((each) => (each.id === saved.id ? saved : each)),
        )
        show(false)
      },
      onError,
    }),
  )
  const save = loaded.promoCode ? update : add
  const outdated = outdatedMessage(update.error)
  // Held here, not in the alert, so the dialog can't close while it runs.
  const reload = useMutation({
    mutationFn: async () =>
      loaded.promoCode && reloadPromoCode(queryClient, orgSlug, code, loaded.promoCode.id),
    onSuccess: (latest) => {
      update.reset()
      if (latest) setLoaded({ promoCode: latest, loads: loaded.loads + 1 })
      else show(false)
    },
  })
  const error = errorMessage(save.error)
  const busy = save.isPending || reload.isPending

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        save.reset()
        setLoaded({ promoCode, loads: 0 })
        show(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        pending={busy}
        aria-describedby={undefined}
        className="max-h-[95dvh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">
            {loaded.promoCode
              ? m.promo_codes_edit_title({ code: loaded.promoCode.code })
              : m.promo_codes_add_title()}
          </DialogTitle>
        </DialogHeader>
        <PromoCodeForm
          key={loaded.loads}
          orgSlug={orgSlug}
          event={event}
          promoCode={loaded.promoCode}
          pending={save.isPending}
          alert={
            outdated ? (
              <ReloadAlert message={outdated} onReload={() => reload.mutateAsync()} />
            ) : error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null
          }
          onSave={(input) => {
            if (loaded.promoCode) {
              const { id: promoCodeId, version } = loaded.promoCode
              update.mutate({ orgSlug, code, promoCodeId, version, promoCode: input })
            } else add.mutate({ orgSlug, code, promoCode: input })
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

const blankValues = {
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

type PromoCodeValues = typeof blankValues

type CoveredTicketType = PromoCode['ticketTypes'][number]

/** The form for `promoCode`, its times as wall-clock times in `timeZone`. */
function valuesOf(promoCode: PromoCode, timeZone: string): PromoCodeValues {
  const { code, discount, ticketTypes, maxTickets, startsAt, endsAt } = promoCode
  const [startDate, startTime] = startsAt ? dateAndTime(toWallClock(startsAt, timeZone)) : ['', '']
  const [endDate, endTime] = endsAt ? dateAndTime(toWallClock(endsAt, timeZone)) : ['', '']
  return {
    code,
    discountKind: discount?.kind ?? 'none',
    percentage: discount?.kind === 'percentage' ? percentageText(discount.bp) : '',
    amount: discount?.kind === 'amount' ? amountText(discount.cents) : '',
    ticked: ticketTypes.length ? ticketTypes.map(({ id }) => id) : null,
    maxTickets: maxTickets === null ? '' : String(maxTickets),
    startDate,
    startTime,
    endDate,
    endTime,
  }
}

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

/**
 * The server's input for `values`. With all of `ticketTypes` ticked, the code also covers later
 * ones, unless those are the ones it was limited to before: saving something else mustn't widen it.
 */
function toInput(
  values: PromoCodeValues,
  ticketTypes: CoveredTicketType[],
  timeZone: string,
  limitedTo: CoveredTicketType[],
) {
  const { ticked, maxTickets } = values
  const ids = ticketTypes.map(({ id }) => id)
  const covered = ids.filter((id) => !ticked || ticked.includes(id))
  const wasLimitedToAll = limitedTo.length === ids.length
  return {
    code: values.code,
    discount: discountOf(values),
    ticketTypeIds: covered.length === ids.length && !wasLimitedToAll ? null : covered,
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

/** Checks the form as the server will, so each field shows its own error before a round trip. */
function checkPromoCode(values: PromoCodeValues, input: PromoCodeFormInput, editing: boolean) {
  const { error } = (editing ? promoCodeFormEdit : promoCodeFormInput).safeParse(input)
  if (!error) return undefined
  const { fields } = issuesByField(error.issues, fieldAtPath, invalidMessage, values)
  // timeErrors says what is wrong with the times, even while another field is invalid.
  const times = timeErrors(values, input.timeZone, { optional: true, mayHaveEnded: editing })
  return { fields: { ...fields, ...times } }
}

/** The dialog scrolls, and what appears at its end would stay out of sight. */
const showInDialog = (alert: HTMLElement | null) => alert?.scrollIntoView({ block: 'nearest' })

function PromoCodeForm({
  orgSlug,
  event,
  promoCode,
  pending,
  alert,
  onSave,
}: {
  orgSlug: string
  event: Event
  promoCode: PromoCode | undefined
  pending: boolean
  /** Why the last save was refused. */
  alert: ReactNode
  onSave: (input: PromoCodeFormInput) => void
}) {
  const { data: listed } = useSuspenseQuery(ticketTypesQuery(orgSlug, event.shortCode))
  const limitedTo = promoCode?.ticketTypes ?? []
  // The code can be read after the list, and name one added since: saving mustn't drop it unseen.
  const ticketTypes = [
    ...listed,
    ...limitedTo.filter(({ id }) => !listed.some((each) => each.id === id)),
  ]
  const inputOf = (values: PromoCodeValues) =>
    toInput(values, ticketTypes, event.timeZone, limitedTo)
  const isFixed = promoCode?.hasRegistrations ?? false
  const form = useForm({
    defaultValues: promoCode ? valuesOf(promoCode, event.timeZone) : blankValues,
    ...checkedBy((values: PromoCodeValues) =>
      checkPromoCode(values, inputOf(values), Boolean(promoCode)),
    ),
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
                isFixed ? (
                  m.promo_codes_field_code_fixed()
                ) : code ? (
                  <span className="wrap-anywhere">{promoCodeLink(event, code)}</span>
                ) : (
                  m.promo_codes_field_code_hint()
                )
              }
              maxLength={promoCodeLimits.code}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              readOnly={isFixed}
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
          const earliestEnd = range.start || (promoCode ? null : shared.today.toString())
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
                        {...(earliestEnd ? { min: earliestEnd } : {})}
                      />
                    )}
                  </form.Field>
                )}
              </form.Field>
            </div>
          )
        }}
      </form.Subscribe>
      {alert ? (
        <div ref={showInDialog} className="scroll-m-4">
          {alert}
        </div>
      ) : null}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" pending={pending}>
            {m.promo_codes_cancel()}
          </Button>
        </DialogClose>
        <Button type="submit" working={pending}>
          {pending ? m.events_saving() : promoCode ? m.promo_codes_save() : m.promo_codes_add()}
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
  ticketTypes: CoveredTicketType[]
  ticked: string[] | null
  priceOf: (ticketType: CoveredTicketType, covered: boolean) => string | null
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
