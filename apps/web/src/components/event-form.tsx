import { type AnyFieldApi, useForm } from '@tanstack/react-form'
import { useHydrated } from '@tanstack/react-router'
import { type Event, eventLimits } from '@venuta/core'
import type { ReactNode } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { Textarea } from '#/components/ui/textarea'
import { type EventFormInput, eventFormInput } from '#/lib/event-input'
import { toWallClock } from '#/lib/wall-clock'
import { m } from '#/paraglide/messages'

/** One string per input, as the inputs hold them; `toInput` turns them into the server's input. */
export type EventFormValues = {
  title: string
  description: string
  startsAt: string
  endsAt: string
  timeZone: string
  locationKind: 'in_person' | 'online'
  venueName: string
  address: string
  url: string
  capacity: string
}

/** A blank form for a new Event in `timeZone`. */
export function newEventValues(timeZone: string): EventFormValues {
  return {
    title: '',
    description: '',
    startsAt: '',
    endsAt: '',
    timeZone,
    locationKind: 'in_person',
    venueName: '',
    address: '',
    url: '',
    capacity: '',
  }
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
        ? { kind: locationKind, venueName, address }
        : { kind: locationKind, url },
    capacity: capacity.trim() ? Number(capacity) : null,
  } satisfies EventFormInput
}

const invalidMessage: Record<keyof EventFormValues, () => string> = {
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

function isField(name: unknown): name is keyof EventFormValues {
  return typeof name === 'string' && Object.hasOwn(invalidMessage, name)
}

/** The field an issue at `path` of the server's input belongs to. */
function fieldAt([first, second]: readonly PropertyKey[]) {
  const name = first === 'location' && second !== 'kind' ? second : first
  if (name === 'location' || name === 'kind') return 'locationKind'
  return isField(name) ? name : 'title'
}

/** Checks the form as the server will, so each field shows its own error before a round trip. */
function validate({ value }: { value: EventFormValues }) {
  const result = eventFormInput.safeParse(toInput(value))
  if (result.success) return undefined
  const fields: Partial<Record<keyof EventFormValues, string>> = {}
  for (const issue of result.error.issues) {
    const field = fieldAt(issue.path)
    fields[field] ??= invalidMessage[field]()
  }
  return { fields }
}

// Zones this runtime knows; an Event's zone is added when it isn't among them.
const timeZones = Intl.supportedValuesOf('timeZone')

/** Creates or edits an Event. `onSave` gets the input for `event.create` or `event.update`. */
export function EventForm({
  defaultValues,
  submitLabel,
  pendingLabel,
  pending,
  error,
  onSave,
}: {
  defaultValues: EventFormValues
  submitLabel: string
  pendingLabel: string
  pending: boolean
  error: string | null
  onSave: (input: EventFormInput) => void
}) {
  // Server-rendered, so a submit before hydration would post the form natively.
  const hydrated = useHydrated()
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
          <Field field={field} label={m.events_field_title()}>
            <Input
              {...inputProps(field)}
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
              maxLength={eventLimits.title}
              required
            />
          </Field>
        )}
      </form.Field>
      <form.Field name="description">
        {(field) => (
          <Field field={field} label={m.events_field_description()}>
            <Textarea
              {...inputProps(field)}
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
              maxLength={eventLimits.description}
            />
          </Field>
        )}
      </form.Field>
      <form.Field name="startsAt">
        {(field) => (
          <Field
            field={field}
            label={m.events_field_starts_at()}
            hint={m.events_field_times_hint()}
          >
            <Input
              {...inputProps(field)}
              type="datetime-local"
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
              required
            />
          </Field>
        )}
      </form.Field>
      <form.Field name="endsAt">
        {(field) => (
          <Field field={field} label={m.events_field_ends_at()}>
            <Input
              {...inputProps(field)}
              type="datetime-local"
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
              required
            />
          </Field>
        )}
      </form.Field>
      <form.Field name="timeZone">
        {(field) => (
          <Field field={field} label={m.events_field_time_zone()}>
            <NativeSelect
              {...inputProps(field)}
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
          </Field>
        )}
      </form.Field>
      <form.Field name="locationKind">
        {(field) => (
          <Field field={field} label={m.events_field_location()}>
            <NativeSelect
              {...inputProps(field)}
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
          </Field>
        )}
      </form.Field>
      <form.Subscribe selector={(state) => state.values.locationKind}>
        {(locationKind) =>
          locationKind === 'in_person' ? (
            <>
              <form.Field name="venueName">
                {(field) => (
                  <Field field={field} label={m.events_field_venue_name()}>
                    <Input
                      {...inputProps(field)}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                      maxLength={eventLimits.venueName}
                      required
                    />
                  </Field>
                )}
              </form.Field>
              <form.Field name="address">
                {(field) => (
                  <Field field={field} label={m.events_field_address()}>
                    <Textarea
                      {...inputProps(field)}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                      maxLength={eventLimits.address}
                      required
                    />
                  </Field>
                )}
              </form.Field>
            </>
          ) : (
            <form.Field name="url">
              {(field) => (
                <Field field={field} label={m.events_field_url()}>
                  <Input
                    {...inputProps(field)}
                    type="url"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    maxLength={eventLimits.url}
                    required
                  />
                </Field>
              )}
            </form.Field>
          )
        }
      </form.Subscribe>
      <form.Field name="capacity">
        {(field) => (
          <Field
            field={field}
            label={m.events_field_capacity()}
            hint={m.events_field_capacity_hint()}
          >
            <Input
              {...inputProps(field)}
              type="number"
              inputMode="numeric"
              min={1}
              max={eventLimits.capacity}
              step={1}
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
            />
          </Field>
        )}
      </form.Field>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? pendingLabel : submitLabel}
      </Button>
    </form>
  )
}

/** The props every input shares: its id, blur handling and error description. */
function inputProps(field: AnyFieldApi) {
  const invalid = field.state.meta.errors.length > 0
  return {
    id: field.name,
    name: field.name,
    onBlur: field.handleBlur,
    'aria-invalid': invalid || undefined,
    'aria-describedby': invalid ? `${field.name}-error` : undefined,
  }
}

function Field({
  field,
  label,
  hint,
  children,
}: {
  field: AnyFieldApi
  label: string
  hint?: string
  children: ReactNode
}) {
  const [error] = field.state.meta.errors
  return (
    <div className="space-y-2">
      <Label htmlFor={field.name}>{label}</Label>
      {children}
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={`${field.name}-error`} className="text-sm text-destructive">
          {String(error)}
        </p>
      ) : null}
    </div>
  )
}
