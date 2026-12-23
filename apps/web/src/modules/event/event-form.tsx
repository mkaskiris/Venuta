import { useForm } from '@tanstack/react-form'
import { type Currency, currencies, eventLimits } from '@venuta/core/rules'
import type { ComponentProps, ReactNode } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { Textarea } from '#/components/ui/textarea'
import { issuesByField } from '#/lib/form-issues'
import type { Event } from '#/modules/event/event.queries'
import { type EventFormInput, eventFormInput } from '#/modules/event/event-input'
import { toWallClock } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

const blankValues = {
  namedTickets: false,
  title: '',
  category: '',
  description: '',
  startsAt: '',
  endsAt: '',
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

/** A blank form for a new Event in `timeZone`. */
export function newEventValues(timeZone: string): EventFormValues {
  return { ...blankValues, timeZone }
}

/** The form for `event`, its times as wall-clock times in its own time zone. */
export function eventValues(event: Event): EventFormValues {
  const { location } = event
  return {
    namedTickets: event.namedTickets,
    title: event.title,
    category: event.category,
    description: event.description,
    startsAt: toWallClock(event.startsAt, event.timeZone),
    endsAt: toWallClock(event.endsAt, event.timeZone),
    timeZone: event.timeZone,
    locationKind: location.kind,
    venueName: location.kind === 'in_person' ? location.venueName : '',
    address: location.kind === 'in_person' ? location.address : '',
    url: location.kind === 'online' ? location.url : '',
    currency: event.currency,
  }
}

function toInput({ locationKind, venueName, address, url, currency, ...rest }: EventFormValues) {
  return {
    ...rest,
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

const invalidMessage: Record<FieldName, () => string> = {
  title: m.events_title_invalid,
  category: m.events_category_invalid,
  description: m.events_description_invalid,
  startsAt: m.events_starts_at_invalid,
  endsAt: m.events_ends_at_invalid,
  timeZone: m.events_time_zone_invalid,
  locationKind: m.events_location_invalid,
  venueName: m.events_venue_name_invalid,
  address: m.events_address_invalid,
  url: m.events_url_invalid,
  currency: m.events_invalid,
  namedTickets: m.events_invalid,
}

/** The field that shows an issue at each path of the server's input. */
const fieldAtPath: Partial<Record<string, FieldName>> = {
  title: 'title',
  category: 'category',
  description: 'description',
  startsAt: 'startsAt',
  endsAt: 'endsAt',
  timeZone: 'timeZone',
  location: 'locationKind',
  'location.kind': 'locationKind',
  'location.venueName': 'venueName',
  'location.address': 'address',
  'location.url': 'url',
  currency: 'currency',
  namedTickets: 'namedTickets',
}

/** Checks the form as the server will, so each field shows its own error before a round trip. */
function validate(value: EventFormValues, defaultCurrency: Currency) {
  const result = eventFormInput.safeParse(toEventInput(value, defaultCurrency))
  if (result.success) return undefined
  const { fields, unplaced } = issuesByField(result.error.issues, fieldAtPath, invalidMessage)
  return { form: unplaced ? m.events_invalid() : undefined, fields }
}

// Zones this runtime knows; an Event's zone is added when it isn't among them.
const timeZones = Intl.supportedValuesOf('timeZone')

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
    validators: { onSubmit: ({ value }) => validate(value, defaultCurrency) },
    onSubmit: ({ value }) => onSave(toEventInput(value, defaultCurrency)),
  })
  return { form, defaultValues, defaultCurrency }
}

/** Creates or edits an Event. */
export function EventForm({
  draft: { form, defaultValues, defaultCurrency },
  submitLabel,
  pendingLabel,
  pending,
  disabled = false,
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
  /** Holds the submit button while something else is writing. */
  disabled?: boolean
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
    <form
      method="post"
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="title">
        {(field) => (
          <TextField
            field={field}
            label={m.events_field_title()}
            maxLength={eventLimits.title}
            required
          />
        )}
      </form.Field>
      <form.Field name="category">
        {(field) => (
          <TextField
            field={field}
            label={m.events_field_category()}
            maxLength={eventLimits.category}
          />
        )}
      </form.Field>
      <form.Field name="description">
        {(field) => (
          <TextAreaField
            field={field}
            label={m.events_field_description()}
            maxLength={eventLimits.description}
          />
        )}
      </form.Field>
      <div className="grid gap-4 border-t pt-4 md:grid-cols-3">
        <form.Field name="startsAt">
          {(field) => (
            <TextField
              field={field}
              label={m.events_field_starts_at()}
              hint={hasAgenda ? m.agenda_moves_hint() : m.events_field_times_hint()}
              type="datetime-local"
              required
            />
          )}
        </form.Field>
        <form.Field name="endsAt">
          {(field) => (
            <TextField
              field={field}
              label={m.events_field_ends_at()}
              type="datetime-local"
              required
            />
          )}
        </form.Field>
        <form.Field name="timeZone">
          {(field) => (
            <Field field={field} label={m.events_field_time_zone()}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                >
                  {(timeZones.includes(field.state.value)
                    ? timeZones
                    : [field.state.value, ...timeZones]
                  ).map((zone) => (
                    <NativeSelectOption key={zone} value={zone}>
                      {zone}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </Field>
          )}
        </form.Field>
      </div>
      <div className="grid gap-4 border-t pt-4 sm:grid-cols-[auto_1fr]">
        <form.Field name="locationKind">
          {(field) => (
            <Field field={field} label={m.events_field_location()}>
              {(control) => (
                <NativeSelect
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
        <div className="min-w-0 space-y-4">
          <form.Subscribe selector={(state) => state.values.locationKind}>
            {(locationKind) =>
              locationKind === 'in_person' ? (
                <>
                  <form.Field name="venueName">
                    {(field) => (
                      <TextField
                        field={field}
                        label={m.events_field_venue_name()}
                        maxLength={eventLimits.venueName}
                        required
                      />
                    )}
                  </form.Field>
                  <form.Field name="address">
                    {(field) => (
                      <TextAreaField
                        field={field}
                        label={m.events_field_address()}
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
                      field={field}
                      label={m.events_field_url()}
                      type="url"
                      maxLength={eventLimits.url}
                      required
                    />
                  )}
                </form.Field>
              )
            }
          </form.Subscribe>
        </div>
      </div>
      <div className="border-t pt-4">
        <form.Field name="currency">
          {(field) => (
            <Field
              field={field}
              label={m.events_field_currency()}
              hint={currencyLocked ? m.events_currency_locked_hint() : undefined}
            >
              {(control) => (
                <NativeSelect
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
      </div>
      {accountCurrency ? (
        <form.Subscribe selector={(state) => state.values.currency || defaultCurrency}>
          {(chosen) =>
            chosen === accountCurrency ? null : (
              <Alert>
                <AlertDescription>
                  {m.events_currency_fee_warning({ account: accountCurrency, currency: chosen })}
                </AlertDescription>
              </Alert>
            )
          }
        </form.Subscribe>
      ) : null}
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
      <Button type="submit" disabled={pending || disabled}>
        {pending ? pendingLabel : submitLabel}
      </Button>
    </form>
  )
}

/** What the helpers below read of a TanStack Form field holding a `TValue`. */
interface FormField<TValue> {
  name: string
  state: { value: TValue; meta: { errors: readonly unknown[] } }
  handleChange: (value: TValue) => void
  handleBlur: () => void
}

/** The props a control needs to belong to its label, hint and error. */
type ControlProps = {
  id: string
  name: string
  onBlur: () => void
  'aria-invalid': true | undefined
  'aria-describedby': string | undefined
}

/** A label, the control `children` renders, an optional hint and the field's first error. */
export function Field({
  field,
  label,
  hint,
  children,
}: {
  field: Omit<FormField<unknown>, 'handleChange'>
  label: string
  hint?: string | undefined
  children: (control: ControlProps) => ReactNode
}) {
  const [error] = field.state.meta.errors
  const hintId = `${field.name}-hint`
  const errorId = `${field.name}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ')
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={field.name}>{label}</Label>
      {children({
        id: field.name,
        name: field.name,
        onBlur: field.handleBlur,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy || undefined,
      })}
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-destructive">
          {String(error)}
        </p>
      ) : null}
    </div>
  )
}

type FieldLabels = { field: FormField<string>; label: string; hint?: string }

export function TextField({
  field,
  label,
  hint,
  ...props
}: FieldLabels & ComponentProps<typeof Input>) {
  return (
    <Field field={field} label={label} hint={hint}>
      {(control) => (
        <Input
          {...control}
          {...props}
          value={field.state.value}
          onChange={(e) => field.handleChange(e.target.value)}
        />
      )}
    </Field>
  )
}

export function TextAreaField({
  field,
  label,
  hint,
  ...props
}: FieldLabels & ComponentProps<typeof Textarea>) {
  return (
    <Field field={field} label={label} hint={hint}>
      {(control) => (
        <Textarea
          {...control}
          {...props}
          value={field.state.value}
          onChange={(e) => field.handleChange(e.target.value)}
        />
      )}
    </Field>
  )
}
