import { useForm } from '@tanstack/react-form'
import { type Currency, currencies, eventLimits } from '@venuta/core/rules'
import { type ReactNode, useRef } from 'react'
import { Temporal } from 'temporal-polyfill'
import { CheckedForm } from '#/components/checked-form'
import { DateTimeField, dateMistake, timeMistake } from '#/components/date-time-field'
import { Field, TextAreaField, TextField } from '#/components/text-field'
import { TimeZoneField } from '#/components/time-zone-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { fieldProps, pickerProps, textFieldProps } from '#/lib/form-field'
import { blankOr, checkedBy, issuesByField } from '#/lib/form-issues'
import { heldDate, movedEnd, readTime } from '#/lib/typed-date'
import type { Event } from '#/modules/event/event.queries'
import { EventCard } from '#/modules/event/event-card'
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

type FieldName = keyof EventFormValues
type TimeField = 'startDate' | 'startTime' | 'endDate' | 'endTime'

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
  // The start and end as they were when the start began to change, and as that left them.
  const edit = useRef<Record<'from' | 'to', { start: string; end: string }>>(null)

  /**
   * Moves the end along with the start by as many days. Each keystroke counts from where the edit
   * began, because "3 mar 2028" is a date in 2020 on its way.
   */
  function changeStartDate(startDate: string) {
    const start = form.state.values.startDate
    const end = form.state.values.endDate
    const editing = edit.current?.to.start === start && edit.current.to.end === end
    const from = editing && edit.current ? edit.current.from : { start, end }
    const to = { start: startDate, end: movedEnd(from.end, from.start, startDate) }
    edit.current = { from, to }
    form.setFieldValue('startDate', to.start)
    if (to.end !== end) form.setFieldValue('endDate', to.end)
  }

  /** Ends the edit, unless the start still can't be read and may yet be corrected. */
  function settleStartDate() {
    if (heldDate(form.state.values.startDate)) edit.current = null
  }
  return { form, defaultValues, defaultCurrency, changeStartDate, settleStartDate }
}

/** Creates or edits an Event, in the cards its read-only details use. */
export function EventForm({
  draft: { form, defaultValues, defaultCurrency, changeStartDate, settleStartDate },
  submitLabel,
  pendingLabel,
  pending,
  writing = false,
  error,
  registeredCount = 0,
  hasAgenda = false,
  accountCurrency,
  currencyLocked = false,
}: {
  draft: ReturnType<typeof useEventForm>
  submitLabel: string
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
}) {
  return (
    <CheckedForm form={form}>
      <EventCard title={m.events_group_about()}>
        <EventFields>
          <div className="md:col-span-full">
            <form.Field name="title">
              {(field) => (
                <TextField
                  {...textFieldProps(field)}
                  label={m.events_field_title()}
                  maxLength={eventLimits.title}
                  required
                />
              )}
            </form.Field>
          </div>
          <form.Field name="category">
            {(field) => (
              <TextField
                {...textFieldProps(field)}
                label={m.events_field_category()}
                maxLength={eventLimits.category}
              />
            )}
          </form.Field>
          <div className="md:col-span-full">
            <form.Field name="description">
              {(field) => (
                <TextAreaField
                  {...textFieldProps(field)}
                  label={m.events_field_description()}
                  maxLength={eventLimits.description}
                />
              )}
            </form.Field>
          </div>
        </EventFields>
      </EventCard>
      <EventCard title={m.events_group_when()}>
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
                            onChange: changeStartDate,
                            onSettled: settleStartDate,
                          }}
                          time={pickerProps(time)}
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
      </EventCard>
      <EventCard title={m.events_group_where()}>
        <EventFields>
          <form.Field name="locationKind">
            {(field) => (
              <Field {...fieldProps(field)} label={m.events_field_location()}>
                {(control) => (
                  <NativeSelect
                    fullWidth
                    onBlur={field.handleBlur}
                    {...control}
                    value={field.state.value}
                    onChange={(e) =>
                      field.handleChange(e.target.value === 'online' ? 'online' : 'in_person')
                    }
                  >
                    <NativeSelectOption value="in_person">
                      {m.events_location_in_person()}
                    </NativeSelectOption>
                    <NativeSelectOption value="online">
                      {m.events_location_online()}
                    </NativeSelectOption>
                  </NativeSelect>
                )}
              </Field>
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
                        maxLength={eventLimits.venueName}
                        required
                      />
                    )}
                  </form.Field>
                  <div className="md:col-span-full">
                    <form.Field name="address">
                      {(field) => (
                        <TextAreaField
                          {...textFieldProps(field)}
                          label={m.events_field_address()}
                          maxLength={eventLimits.address}
                          required
                        />
                      )}
                    </form.Field>
                  </div>
                </>
              ) : (
                <div className="md:col-span-2">
                  <form.Field name="url">
                    {(field) => (
                      <TextField
                        {...textFieldProps(field)}
                        label={m.events_field_url()}
                        type="url"
                        maxLength={eventLimits.url}
                        required
                      />
                    )}
                  </form.Field>
                </div>
              )
            }
          </form.Subscribe>
        </EventFields>
      </EventCard>
      <EventCard title={m.events_section_tickets()}>
        <EventFields>
          <form.Field name="currency">
            {(field) => (
              <Field
                {...fieldProps(field)}
                label={m.events_field_currency()}
                hint={currencyLocked ? m.events_currency_locked_hint() : undefined}
              >
                {(control) => (
                  <NativeSelect
                    fullWidth
                    onBlur={field.handleBlur}
                    {...control}
                    value={field.state.value || defaultCurrency}
                    disabled={currencyLocked}
                    onChange={(e) => {
                      const chosen = currencies.find((code) => code === e.target.value)
                      if (chosen) field.handleChange(chosen)
                    }}
                  >
                    {currencies.map((code) => (
                      <NativeSelectOption key={code} value={code}>
                        {code}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            )}
          </form.Field>
          {accountCurrency ? (
            <form.Subscribe selector={(state) => state.values.currency || defaultCurrency}>
              {(chosen) =>
                chosen === accountCurrency ? null : (
                  <div className="md:col-span-full">
                    <Alert>
                      <AlertDescription>
                        {m.events_currency_fee_warning({
                          account: accountCurrency,
                          currency: chosen,
                        })}
                      </AlertDescription>
                    </Alert>
                  </div>
                )
              }
            </form.Subscribe>
          ) : null}
          <div className="md:col-span-full">
            <form.Field name="namedTickets">
              {(field) => (
                <Label>
                  <input
                    type="checkbox"
                    checked={field.state.value}
                    onChange={(change) => field.handleChange(change.target.checked)}
                  />
                  {m.events_named_tickets()}
                </Label>
              )}
            </form.Field>
          </div>
        </EventFields>
      </EventCard>
      {registeredCount > 0 ? (
        <form.Subscribe selector={(state) => changesTimeOrPlace(state.values, defaultValues)}>
          {(changed) =>
            changed ? (
              <Alert>
                <AlertDescription>
                  {m.events_attendees_notified({ count: registeredCount })}
                </AlertDescription>
              </Alert>
            ) : null
          }
        </form.Subscribe>
      ) : null}
      <form.Subscribe selector={(state) => state.errors}>
        {([formError]) => {
          const shown = error ?? formError
          return shown ? (
            <Alert variant="destructive">
              <AlertDescription>{String(shown)}</AlertDescription>
            </Alert>
          ) : null
        }}
      </form.Subscribe>
      <div className="grid sm:justify-start">
        <Button type="submit" pending={writing} working={pending}>
          {pending ? pendingLabel : submitLabel}
        </Button>
      </div>
    </CheckedForm>
  )
}

/** A card's fields, three to a row on a wide screen. */
function EventFields({ children }: { children: ReactNode }) {
  return <div className="grid items-start gap-4 md:grid-cols-3">{children}</div>
}
