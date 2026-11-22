import { useForm } from '@tanstack/react-form'
import type { Event } from '@venuta/core'
import { eventLimits } from '@venuta/core/rules'
import type { ComponentProps, ReactNode } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { Textarea } from '#/components/ui/textarea'
import { type EventFormInput, eventFormInput } from '#/modules/event/event-input'
import { toWallClock } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

const blankValues = {
  title: '',
  description: '',
  startsAt: '',
  endsAt: '',
  timeZone: '',
  locationKind: 'in_person' as Event['location']['kind'],
  venueName: '',
  address: '',
  url: '',
  capacity: '',
}

/** One string per input, as the inputs hold them; `toInput` turns them into the server's input. */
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
    title: event.title,
    description: event.description,
    startsAt: toWallClock(event.startsAt, event.timeZone),
    endsAt: toWallClock(event.endsAt, event.timeZone),
    timeZone: event.timeZone,
    locationKind: location.kind,
    venueName: location.kind === 'in_person' ? location.venueName : '',
    address: location.kind === 'in_person' ? location.address : '',
    url: location.kind === 'online' ? location.url : '',
    capacity: event.capacity === null ? '' : String(event.capacity),
  }
}

function toInput({ locationKind, venueName, address, url, capacity, ...rest }: EventFormValues) {
  return {
    ...rest,
    location:
      locationKind === 'in_person'
        ? { kind: locationKind, venueName: venueName.trim(), address: address.trim() }
        : { kind: locationKind, url },
    capacity: capacity.trim() ? Number(capacity) : null,
  } satisfies EventFormInput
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
  description: m.events_description_invalid,
  startsAt: m.events_starts_at_invalid,
  endsAt: m.events_ends_at_invalid,
  timeZone: m.events_time_zone_invalid,
  locationKind: m.events_location_invalid,
  venueName: m.events_venue_name_invalid,
  address: m.events_address_invalid,
  url: m.events_url_invalid,
  capacity: m.events_capacity_invalid,
}

/** The field that shows an issue at each path of the server's input. */
const fieldAtPath: Partial<Record<string, FieldName>> = {
  title: 'title',
  description: 'description',
  startsAt: 'startsAt',
  endsAt: 'endsAt',
  timeZone: 'timeZone',
  location: 'locationKind',
  'location.kind': 'locationKind',
  'location.venueName': 'venueName',
  'location.address': 'address',
  'location.url': 'url',
  capacity: 'capacity',
}

/** Checks the form as the server will, so each field shows its own error before a round trip. */
function validate({ value }: { value: EventFormValues }) {
  const result = eventFormInput.safeParse(toInput(value))
  if (result.success) return undefined
  const fields: Partial<Record<FieldName, string>> = {}
  let form: string | undefined
  for (const issue of result.error.issues) {
    const field = fieldAtPath[issue.path.join('.')]
    if (field) fields[field] ??= invalidMessage[field]()
    else form ??= m.events_invalid()
  }
  return { form, fields }
}

// Zones this runtime knows; an Event's zone is added when it isn't among them.
const timeZones = Intl.supportedValuesOf('timeZone')

/** Creates or edits an Event. `onSave` gets the input for `event.create` or `event.update`. */
export function EventForm({
  defaultValues,
  submitLabel,
  pendingLabel,
  pending,
  disabled = false,
  error,
  registeredCount = 0,
  onSave,
}: {
  defaultValues: EventFormValues
  submitLabel: string
  pendingLabel: string
  pending: boolean
  /** Holds the submit button while something else is writing. */
  disabled?: boolean
  error: string | null
  /** Attendees a change to the times or location emails; the form says so once one is made. */
  registeredCount?: number
  onSave: (input: EventFormInput) => void
}) {
  const form = useForm({
    defaultValues,
    validators: { onSubmit: validate },
    onSubmit: ({ value }) => onSave(toInput(value)),
  })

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
      <form.Field name="description">
        {(field) => (
          <TextAreaField
            field={field}
            label={m.events_field_description()}
            maxLength={eventLimits.description}
          />
        )}
      </form.Field>
      <form.Field name="startsAt">
        {(field) => (
          <TextField
            field={field}
            label={m.events_field_starts_at()}
            hint={m.events_field_times_hint()}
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
                <NativeSelectOption value="online">{m.events_location_online()}</NativeSelectOption>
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
      <form.Field name="capacity">
        {(field) => (
          <TextField
            field={field}
            label={m.events_field_capacity()}
            hint={m.events_field_capacity_hint()}
            type="number"
            inputMode="numeric"
            min={1}
            max={eventLimits.capacity}
            step={1}
          />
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
function Field({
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
    <div className="space-y-2">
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

function TextField({ field, label, hint, ...props }: FieldLabels & ComponentProps<typeof Input>) {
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

function TextAreaField({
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
