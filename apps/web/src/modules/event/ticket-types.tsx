import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { TicketType } from '@venuta/core'
import {
  amountText,
  nextTicketLook,
  parseMoney,
  parseVatRate,
  type TicketLook,
  type TicketTypeInput,
  ticketLooks,
  ticketTypeInput,
  ticketTypeLimits,
  vatRateText,
} from '@venuta/core/rules'
import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { ConfirmCancelDialog } from '#/components/confirm-cancel'
import { TextField } from '#/components/text-field'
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
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Menu, MenuItem } from '#/components/ui/menu'
import { textFieldProps } from '#/lib/form-field'
import { issuesByField } from '#/lib/form-issues'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { cacheTicketTypes, type Event, ticketTypesQuery } from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import { SmallTicket, Ticket, TicketSwatch } from '#/modules/event/ticket'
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
  // Keeps the row of the Ticket Type being edited when a refetch finds it deleted: its dialog
  // holds what was typed.
  const [editing, setEditing] = useState<TicketType | null>(null)
  const deleted = editing && !latest.some(({ id }) => id === editing.id)
  const ticketTypes = deleted ? [...latest, editing] : latest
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
                <p className="font-semibold">{ticketType.name}</p>
                <p className="text-muted-foreground">
                  {priceLabel(ticketType.priceCents, event.currency)}
                  {ticketType.priceCents > 0
                    ? ` · ${m.ticket_types_vat({ rate: vatRateText(ticketType.vatRateBp) })}`
                    : null}
                </p>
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
                    onOpenChange={(open) => setEditing(open ? ticketType : null)}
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
        if (busy) return
        save.reset()
        reload.reset()
        setLoaded(ticketType)
        show(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[95dvh] overflow-y-auto">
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
        {outdated ? (
          <Alert variant="destructive">
            <AlertDescription>
              <p>{reload.isError ? m.auth_something_wrong() : outdated}</p>
              <Button variant="outline" disabled={reload.isPending} onClick={() => reload.mutate()}>
                {m.events_reload()}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={busy}>
              {m.dialog_close()}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type TicketTypeValues = {
  name: string
  ticketDescription: string
  price: string
  vatRate: string
  capacity: string
  /** Undefined while Venuta picks it. */
  look: TicketLook | undefined
}

type FieldName = Exclude<keyof TicketTypeValues, 'look'>

/** The form's strings as the server's input; a field that doesn't parse becomes NaN, which the schema refuses. */
function toInput(values: TicketTypeValues) {
  return {
    name: values.name,
    description: values.ticketDescription,
    priceCents: parseMoney(values.price) ?? Number.NaN,
    vatRateBp: parseVatRate(values.vatRate) ?? Number.NaN,
    capacity: values.capacity.trim() ? Number(values.capacity) : null,
    look: values.look,
  } satisfies TicketTypeInput
}

/** The field that shows an issue at each path of the server's input. */
const fieldAtPath: Partial<Record<string, FieldName>> = {
  name: 'name',
  description: 'ticketDescription',
  priceCents: 'price',
  vatRateBp: 'vatRate',
  capacity: 'capacity',
}

const invalidMessage: Record<FieldName, () => string> = {
  name: m.ticket_types_name_invalid,
  ticketDescription: m.ticket_types_description_invalid,
  price: m.ticket_types_price_invalid,
  vatRate: m.ticket_types_vat_rate_invalid,
  capacity: m.events_capacity_invalid,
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
  onSave: (input: TicketTypeInput) => void
}) {
  const { data: org } = useSuspenseQuery(orpc.org.get.queryOptions({ input: { orgSlug } }))
  const defaultValues: TicketTypeValues = {
    name: ticketType?.name ?? '',
    ticketDescription: ticketType?.description ?? '',
    price: ticketType ? amountText(ticketType.priceCents) : '',
    vatRate: ticketType ? vatRateText(ticketType.vatRateBp) : '0',
    capacity: ticketType?.capacity == null ? '' : String(ticketType.capacity),
    look: ticketType?.look,
  }
  const form = useForm({
    defaultValues,
    validators: {
      onSubmit: ({ value }) => {
        const result = ticketTypeInput.safeParse(toInput(value))
        if (result.success) return undefined
        return { fields: issuesByField(result.error.issues, fieldAtPath, invalidMessage).fields }
      },
    },
    onSubmit: ({ value }) => onSave(toInput(value)),
  })

  return (
    <form
      method="post"
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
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
        <form.Subscribe selector={({ values: { name, look } }) => ({ name, look })}>
          {({ name, look }) => (
            <div aria-hidden="true" className="w-42 shrink-0 sm:w-46">
              <Ticket
                look={look ?? nextLook}
                orgName={org.name}
                ticketType={name}
                startsAt={event.startsAt}
                timeZone={event.timeZone}
                bannerUrl={event.bannerUrl}
              />
            </div>
          )}
        </form.Subscribe>
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? m.events_saving() : m.ticket_types_save()}
      </Button>
    </form>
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
