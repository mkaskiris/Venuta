import { useForm } from '@tanstack/react-form'
import { type Currency, currencies, eventLimits } from '@venuta/core/rules'
import { Building2, Video } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { Temporal } from 'temporal-polyfill'
import { CheckedForm } from '#/components/checked-form'
import { ChoiceField } from '#/components/choice-field'
import { DateTimeField, dateMistake, timeMistake } from '#/components/date-time-field'
import { TextAreaField, TextField } from '#/components/text-field'
import { TimeZoneField } from '#/components/time-zone-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CardContent, CardFooter } from '#/components/ui/card'
import { Label } from '#/components/ui/label'
import { Switch } from '#/components/ui/switch'
import { fieldProps, pickerProps, textFieldProps } from '#/lib/form-field'
import { blankOr, checkedBy, issuesByField } from '#/lib/form-issues'
import { heldDate, movedEnd, readTime } from '#/lib/typed-date'
import type { Event } from '#/modules/event/event.queries'
import { EventCard, EventGroup } from '#/modules/event/event-groups'
import { type EventFormInput, eventFormInput } from '#/modules/event/event-input'
import { timeProblems, toWallClock } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

const blankValues = {
  namedTickets: false,
  title: '',
  category: '',
  description: '',
  /** Dates are `YYYY-MM-DD` and times `HH:mm`, or what was typed while it can't be read. */
  startDate: '',
  startTime: '',
  endDate: '',
  endTime: '',
  timeZone: '',
  locationKind: 'in_person' as Event['location']['kind'],
  venueName: '',
  address: '',
  url: '',
  /** Empty until chosen: the form then shows and sends `defaultCurrency`. */
  currency: '' as Currency | '',
}

/** One value per input, as the inputs hold them; `toInput` turns them into the server's input. */
export type EventFormValues = typeof blankValues

const currencySymbols: Record<Currency, string> = { EUR: '€', GBP: '£', USD: '$' }

type FieldName = keyof EventFormValues
const timeFields = ['startDate', 'startTime', 'endDate', 'endTime'] as const
type TimeField = (typeof timeFields)[number]
type Times = Pick<EventFormValues, TimeField>

const sameTimes = (a: Times, b: Times) => timeFields.every((field) => a[field] === b[field])

/** `wallClock` (`YYYY-MM-DDTHH:mm`) as the form's date and time. */
function dateAndTime(wallClock: string): [date: string, time: string] {
  const at = wallClock.indexOf('T')
  return [wallClock.slice(0, at), wallClock.slice(at + 1)]
}

/** The form for a new Event in `timeZone`, for two hours from the next full hour. */
export function newEventValues(timeZone: string, now = new Date()): EventFormValues {
  const start = Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .round({ smallestUnit: 'hour', roundingMode: 'floor' })
    .add({ hours: 1 })
  const [startDate, startTime] = dateAndTime(
    toWallClock(new Date(start.epochMilliseconds), timeZone),
  )
  const [endDate, endTime] = dateAndTime(
    toWallClock(new Date(start.add({ hours: 2 }).epochMilliseconds), timeZone),
  )
  return { ...blankValues, startDate, startTime, endDate, endTime, timeZone }
}

/** The form for `event`, its times as wall-clock times in its own time zone. */
export function eventValues(event: Event): EventFormValues {
  const { location } = event
  const [startDate, startTime] = dateAndTime(toWallClock(event.startsAt, event.timeZone))
  const [endDate, endTime] = dateAndTime(toWallClock(event.endsAt, event.timeZone))
  return {
    namedTickets: event.namedTickets,
    title: event.title,
    category: event.category,
    description: event.description,
    startDate,
    startTime,
    endDate,
    endTime,
    timeZone: event.timeZone,
    locationKind: location.kind,
    venueName: location.kind === 'in_person' ? location.venueName : '',
    address: location.kind === 'in_person' ? location.address : '',
    url: location.kind === 'online' ? location.url : '',
    currency: event.currency,
  }
}

function toInput({
  startDate,
  startTime,
  endDate,
  endTime,
  locationKind,
  venueName,
  address,
  url,
  currency,
  ...rest
}: EventFormValues) {
  return {
    ...rest,
    startsAt: `${startDate}T${startTime}`,
    endsAt: `${endDate}T${endTime}`,
    location:
      locationKind === 'in_person'
        ? { kind: locationKind, venueName: venueName.trim(), address: address.trim() }
        : { kind: locationKind, url },
  }
}

/** The server's input for `values`, in the currency the select shows. */
function toEventInput(values: EventFormValues, defaultCurrency: Currency) {
  return {
    ...toInput(values),
    currency: values.currency || defaultCurrency,
  } satisfies EventFormInput
}

/**
 * Whether `values` are what `saved` sent. Compares inputs, not the Event that came back, because
 * the server may tidy what it stores.
 */
export function matchesInput(
  values: EventFormValues,
  defaultCurrency: Currency,
  saved: EventFormInput,
) {
  return JSON.stringify(toEventInput(values, defaultCurrency)) === JSON.stringify(saved)
}

/** Whether `values` would change when or where the Event happens, as saved in `saved`. */
function changesTimeOrPlace(values: EventFormValues, saved: EventFormValues) {
  const next = toInput(values)
  const before = toInput(saved)
  return (
    next.startsAt !== before.startsAt ||
    next.endsAt !== before.endsAt ||
    next.timeZone !== before.timeZone ||
    JSON.stringify(next.location) !== JSON.stringify(before.location)
  )
}

const invalidMessage = {
  title: m.events_title_invalid,
  category: m.events_category_invalid,
  description: m.events_description_invalid,
  timeZone: m.events_time_zone_invalid,
  locationKind: m.events_location_invalid,
  venueName: m.events_venue_name_invalid,
  address: m.events_address_invalid,
  url: blankOr(m.events_url_missing, m.events_url_invalid),
  currency: m.events_invalid,
  namedTickets: m.events_invalid,
} satisfies { [Field in Exclude<FieldName, TimeField>]: (value: EventFormValues[Field]) => string }

/** The field that shows an issue at each path of the server's input. */
const fieldAtPath: Partial<Record<string, Exclude<FieldName, TimeField>>> = {
  title: 'title',
  category: 'category',
  description: 'description',
  timeZone: 'timeZone',
  location: 'locationKind',
  'location.kind': 'locationKind',
  'location.venueName': 'venueName',
  'location.address': 'address',
  'location.url': 'url',
  currency: 'currency',
  namedTickets: 'namedTickets',
}

/** What is wrong with the start and end. An error about a time as a whole marks its date too. */
function timeErrors(values: EventFormValues) {
  const { startDate, startTime, endDate, endTime } = values
  const { startsAt, endsAt } = timeProblems(toInput(values))
  const errors: Partial<Record<TimeField, string | null>> = {
    startDate: startDate.trim() ? dateMistake(startDate) : m.events_starts_at_missing(),
    startTime: startTime.trim() ? timeMistake(startTime) : m.time_missing(),
    endDate: endDate.trim() ? dateMistake(endDate) : m.events_ends_at_missing(),
    endTime: endTime.trim() ? timeMistake(endTime) : m.time_missing(),
  }
  if (startsAt) errors.startDate = errors.startTime = startsAt
  if (endsAt) errors.endDate = errors.endTime = endsAt
  return errors
}

/** Checks the form as the server will, so each field shows its own error before a round trip. */
function checkEvent(values: EventFormValues, defaultCurrency: Currency) {
  const { error } = eventFormInput.safeParse(toEventInput(values, defaultCurrency))
  if (!error) return undefined
  const { fields, unplaced } = issuesByField(
    // timeErrors says these, and compares the times even while another field is invalid.
    error.issues.filter(({ path: [field] }) => field !== 'startsAt' && field !== 'endsAt'),
    fieldAtPath,
    invalidMessage,
    values,
  )
  return {
    form: unplaced ? m.events_invalid() : undefined,
    fields: { ...fields, ...timeErrors(values) },
  }
}

/**
 * What an `EventForm` holds. The caller keeps it, so it can outlive the form on screen. `onSave`
 * gets the input for `event.create` or `event.update`.
 */
export function useEventForm({
  defaultValues,
  defaultCurrency = 'EUR',
  onSave,
}: {
  defaultValues: EventFormValues
  /** The currency shown until one is chosen, for a new Event. */
  defaultCurrency?: Currency
  onSave: (input: EventFormInput) => void
}) {
  const form = useForm({
    defaultValues,
    ...checkedBy((values: EventFormValues) => checkEvent(values, defaultCurrency)),
    onSubmit: ({ value }) => onSave(toEventInput(value, defaultCurrency)),
  })
  // `from` is the start as last read, with its end. `to` is what the last change left: once the form
  // holds something else, the end was entered by hand and the edit is over.
  const edit = useRef<Record<'from' | 'to', Times>>(null)

  function current(): Times {
    const { startDate, startTime, endDate, endTime } = form.state.values
    return { startDate, startTime, endDate, endTime }
  }

  function editedFrom(now: Times) {
    return edit.current && sameTimes(edit.current.to, now) ? edit.current.from : now
  }

  /** Moves the end too, counted from where the edit began: "3 mar 2028" passes through 2020. */
  function changeStart(change: Partial<Pick<Times, 'startDate' | 'startTime'>>) {
    const now = current()
    const from = editedFrom(now)
    const start = { ...now, ...change }
    const end = movedEnd(
      { date: from.endDate, time: from.endTime },
      { date: from.startDate, time: from.startTime },
      { date: start.startDate, time: start.startTime },
    )
    const to = { ...start, endDate: end.date, endTime: end.time }
    edit.current = { from, to }
    for (const field of timeFields) {
      if (to[field] !== now[field]) form.setFieldValue(field, to[field])
    }
  }

  /** Ends the edit. A date or time that can't be read yet still counts from when it last could. */
  function settleStart() {
    const now = current()
    const from = editedFrom(now)
    edit.current = {
      from: {
        ...now,
        startDate: heldDate(now.startDate) ? now.startDate : from.startDate,
        startTime: readTime(now.startTime) ? now.startTime : from.startTime,
      },
      to: now,
    }
  }
  return { form, defaultValues, defaultCurrency, changeStart, settleStart }
}

/** Creates or edits an Event, in the card its read-only details use. */
export function EventForm({
  draft: { form, defaultValues, defaultCurrency, changeStart, settleStart },
  submitLabel,
  pendingLabel,
  pending,
  writing = false,
  error,
  registeredCount = 0,
  hasAgenda = false,
  accountCurrency,
  currencyLocked = false,
  beside,
}: {
  draft: ReturnType<typeof useEventForm>
  submitLabel: ReactNode
  pendingLabel: string
  pending: boolean
  /** Something else is writing, so the submit button waits. */
  writing?: boolean
  error: string | null
  /** Attendees a change to the times or location emails; the form says so once one is made. */
  registeredCount?: number
  /** The Event has Sessions, which move with its start date; the form says so beside it. */
  hasAgenda?: boolean
  /** The Org's Stripe account's default currency, uppercase, or null with no account connected. */
  accountCurrency: string | null
  /** The Event has Orders, which fix its currency. */
  currencyLocked?: boolean
  /** At the other end of the submit button's row. */
  beside?: ReactNode
}) {
  return (
    <CheckedForm form={form}>
      <EventCard>
        <EventGroup group="about">
          <form.Field name="title">
            {(field) => (
              <TextField
                {...textFieldProps(field)}
                label={m.events_field_title()}
                size="lg"
                placeholder={m.events_field_title_placeholder()}
                maxLength={eventLimits.title}
                required
              />
            )}
          </form.Field>
          <form.Field name="category">
            {(field) => (
              <TextField
                {...textFieldProps(field)}
                label={m.events_field_category()}
                placeholder={m.events_field_category_placeholder()}
                maxLength={eventLimits.category}
              />
            )}
          </form.Field>
          <form.Field name="description">
            {(field) => (
              <TextAreaField
                {...textFieldProps(field)}
                label={m.events_field_description()}
                placeholder={m.events_field_description_placeholder()}
                maxLength={eventLimits.description}
              />
            )}
          </form.Field>
        </EventGroup>
        <EventGroup group="when">
          <form.Subscribe
            selector={({ values: { startDate, startTime, endDate, timeZone } }) => ({
              startDate,
              // Noon stands in for a time that can't be read, so the offsets stay the start date's.
              startsAt: `${startDate}T${readTime(startTime) ?? '12:00'}`,
              endDate,
              timeZone,
            })}
          >
            {({ startDate, startsAt, endDate, timeZone }) => {
              const days = {
                range: { start: startDate, end: endDate },
                today: Temporal.Now.plainDateISO(timeZone),
              }
              return (
                <div className="grid items-start gap-4 md:grid-cols-2">
                  <form.Field name="startDate">
                    {(date) => (
                      <form.Field name="startTime">
                        {(time) => (
                          <DateTimeField
                            {...days}
                            label={m.events_field_starts_at()}
                            timeLabel={m.events_field_start_time()}
                            hint={hasAgenda ? m.agenda_moves_hint() : m.events_field_times_hint()}
                            date={{
                              ...pickerProps(date),
                              onChange: (startDate) => changeStart({ startDate }),
                              onSettled: settleStart,
                            }}
                            time={{
                              ...pickerProps(time),
                              onChange: (startTime) => changeStart({ startTime }),
                              onSettled: settleStart,
                            }}
                            required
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
                            {...days}
                            label={m.events_field_ends_at()}
                            timeLabel={m.events_field_end_time()}
                            date={pickerProps(date)}
                            time={pickerProps(time)}
                            min={startDate}
                            required
                          />
                        )}
                      </form.Field>
                    )}
                  </form.Field>
                  <div className="md:col-span-full">
                    <form.Field name="timeZone">
                      {(field) => (
                        <TimeZoneField
                          {...fieldProps(field)}
                          label={m.events_field_time_zone()}
                          value={field.state.value}
                          onChange={field.handleChange}
                          wallClock={startsAt}
                          required
                        />
                      )}
                    </form.Field>
                  </div>
                </div>
              )
            }}
          </form.Subscribe>
        </EventGroup>
        <EventGroup group="where">
          <form.Field name="locationKind">
            {(field) => (
              <ChoiceField
                {...pickerProps(field)}
                label={m.events_field_location()}
                labelHidden
                choices={[
                  {
                    value: 'in_person',
                    label: (
                      <>
                        <Building2 aria-hidden />
                        {m.events_location_in_person()}
                      </>
                    ),
                  },
                  {
                    value: 'online',
                    label: (
                      <>
                        <Video aria-hidden />
                        {m.events_location_online()}
                      </>
                    ),
                  },
                ]}
              />
            )}
          </form.Field>
          <form.Subscribe selector={(state) => state.values.locationKind}>
            {(locationKind) =>
              locationKind === 'in_person' ? (
                <>
                  <form.Field name="venueName">
                    {(field) => (
                      <TextField
                        {...textFieldProps(field)}
                        label={m.events_field_venue_name()}
                        placeholder={m.events_field_venue_name_placeholder()}
                        maxLength={eventLimits.venueName}
                        required
                      />
                    )}
                  </form.Field>
                  <form.Field name="address">
                    {(field) => (
                      <TextAreaField
                        {...textFieldProps(field)}
                        label={m.events_field_address()}
                        placeholder={m.events_field_address_placeholder()}
                        maxLength={eventLimits.address}
                        required
                      />
                    )}
                  </form.Field>
                </>
              ) : (
                <form.Field name="url">
                  {(field) => (
                    <TextField
                      {...textFieldProps(field)}
                      label={m.events_field_url()}
                      placeholder="https://"
                      type="url"
                      maxLength={eventLimits.url}
                      required
                    />
                  )}
                </form.Field>
              )
            }
          </form.Subscribe>
        </EventGroup>
        <EventGroup group="tickets">
          <form.Field name="currency">
            {(field) => (
              <ChoiceField
                {...pickerProps(field)}
                label={m.events_field_currency()}
                hint={currencyLocked ? m.events_currency_locked_hint() : undefined}
                value={field.state.value || defaultCurrency}
                disabled={currencyLocked}
                choices={currencies.map((code) => ({
                  value: code,
                  label: (
                    <>
                      <span aria-hidden="true" className="text-base text-success">
                        {currencySymbols[code]}
                      </span>
                      {code}
                    </>
                  ),
                }))}
              />
            )}
          </form.Field>
          {accountCurrency ? (
            <form.Subscribe selector={(state) => state.values.currency || defaultCurrency}>
              {(chosen) =>
                chosen === accountCurrency ? null : (
                  <Alert>
                    <AlertDescription>
                      {m.events_currency_fee_warning({
                        account: accountCurrency,
                        currency: chosen,
                      })}
                    </AlertDescription>
                  </Alert>
                )
              }
            </form.Subscribe>
          ) : null}
          <form.Field name="namedTickets">
            {(field) => (
              <Label className="min-h-11 cursor-pointer justify-between gap-3">
                {m.events_named_tickets()}
                <Switch
                  checked={field.state.value}
                  onChange={(change) => field.handleChange(change.target.checked)}
                />
              </Label>
            )}
          </form.Field>
        </EventGroup>
        {registeredCount > 0 ? (
          <form.Subscribe selector={(state) => changesTimeOrPlace(state.values, defaultValues)}>
            {(changed) =>
              changed ? (
                <CardContent>
                  <Alert>
                    <AlertDescription>
                      {m.events_attendees_notified({ count: registeredCount })}
                    </AlertDescription>
                  </Alert>
                </CardContent>
              ) : null
            }
          </form.Subscribe>
        ) : null}
        <form.Subscribe selector={(state) => state.errors}>
          {([formError]) => {
            const shown = error ?? formError
            return shown ? (
              <CardContent>
                <Alert variant="destructive">
                  <AlertDescription>{String(shown)}</AlertDescription>
                </Alert>
              </CardContent>
            ) : null
          }}
        </form.Subscribe>
        <CardFooter className="gap-3 border-t">
          {beside}
          <div className="ml-auto grid max-sm:flex-1">
            <Button type="submit" pending={writing} working={pending}>
              {pending ? pendingLabel : submitLabel}
            </Button>
          </div>
        </CardFooter>
      </EventCard>
    </CheckedForm>
  )
}
