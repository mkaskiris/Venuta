import { Check, Pencil, Plus, Undo2 } from 'lucide-react'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

type Stage = 'draft' | 'published' | 'day' | 'ended'
type Ticket = { id: string; name: string; price: number; capacity: number | null }
type Question = { id: string; label: string; who: 'buyer' | 'attendee'; required: boolean }
type Session = { id: string; title: string; start: string; end: string; room: string }

function sampleRegistrations(tickets: Ticket[]) {
  const names = ['Amelia Chen', 'Theo Jones', 'Maya Patel', 'Sam Rivera', 'Eva Costa', 'Noah Ali']
  const seats = tickets.flatMap(({ id, capacity }) =>
    Array.from({ length: Math.min(capacity ?? names.length, names.length) }, (_, index) => ({
      id,
      index,
    })),
  )
  return seats
    .sort((a, b) => a.index - b.index)
    .slice(0, names.length)
    .map(({ id }, index) => {
      const name = names[index] ?? ''
      const email = `${name.toLowerCase().replace(' ', '.')}@example.com`
      return { id: email, name, email, ticketId: id, checkedIn: false }
    })
}

export function useSections(stage: Stage, online: boolean, currency: string) {
  const [tickets, setTickets] = useState<Ticket[]>(() => [
    { id: 'general', name: m.prototype_ticket(), price: 0, capacity: null },
  ])
  const [questions, setQuestions] = useState<Question[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [registrations, setRegistrations] = useState<ReturnType<typeof sampleRegistrations>>([])
  // Assign seats once on publication so editing a ticket type never moves a guest.
  if (stage === 'draft' && registrations.length) setRegistrations([])
  if (stage !== 'draft' && !registrations.length) setRegistrations(sampleRegistrations(tickets))
  const attendees = registrations.map((person) => ({
    ...person,
    ticket: tickets.find(({ id }) => id === person.ticketId)?.name ?? '',
  }))
  const taken = (id: string) => registrations.filter((person) => person.ticketId === id).length
  const ended = stage === 'ended'
  const money = new Intl.NumberFormat(getLocale(), { style: 'currency', currency })

  return {
    tickets,
    questions,
    sessions,
    attendees,
    panels: {
      tickets: (
        <Items
          items={tickets}
          change={setTickets}
          ended={ended}
          hint={m.prototype_tickets_hint()}
          add={m.ticket_types_add()}
          title={(ticket) => ticket.name}
          detail={({ id, price, capacity }) =>
            [
              price === 0 ? m.ticket_types_free() : money.format(price),
              capacity === null
                ? m.events_capacity_unlimited()
                : m.ticket_types_taken_of({ taken: taken(id), capacity }),
            ].join(' · ')
          }
          removable={(ticket) => tickets.length > 1 && !taken(ticket.id)}
          fields={(ticket) => (
            <>
              <Field
                label={m.ticket_types_field_name()}
                name="name"
                defaultValue={ticket?.name}
                maxLength={120}
              />
              <Field
                label={m.ticket_types_field_price({ currency })}
                name="price"
                type="number"
                min={0}
                step="0.01"
                defaultValue={ticket?.price ?? 0}
              />
              <Field
                label={m.events_field_capacity()}
                name="capacity"
                type="number"
                min={ticket ? taken(ticket.id) || 1 : 1}
                defaultValue={ticket?.capacity ?? ''}
                required={false}
                placeholder={m.events_capacity_unlimited()}
              />
            </>
          )}
          read={(id, value) => ({
            id,
            name: value('name'),
            price: Number(value('price')),
            capacity: Number(value('capacity')) || null,
          })}
        />
      ),
      registration: (
        <Items<Question>
          items={questions}
          change={setQuestions}
          ended={ended}
          hint={m.prototype_questions_hint()}
          add={m.prototype_question_add()}
          title={(question) => question.label}
          detail={({ who, required }) =>
            [
              who === 'buyer' ? m.prototype_question_buyer() : m.prototype_question_attendee(),
              required ? m.prototype_question_required() : m.prototype_question_optional(),
            ].join(' · ')
          }
          fields={(question) => (
            <>
              <Field
                label={m.prototype_question_label()}
                name="label"
                defaultValue={question?.label}
                placeholder={m.prototype_question_example()}
              />
              <div className="space-y-1.5">
                <Label htmlFor="who">{m.prototype_question_who()}</Label>
                <NativeSelect id="who" name="who" defaultValue={question?.who ?? 'attendee'}>
                  <NativeSelectOption value="attendee">
                    {m.prototype_question_attendee()}
                  </NativeSelectOption>
                  <NativeSelectOption value="buyer">
                    {m.prototype_question_buyer()}
                  </NativeSelectOption>
                </NativeSelect>
              </div>
              <Label>
                <input type="checkbox" name="required" defaultChecked={question?.required} />
                {m.prototype_question_required()}
              </Label>
            </>
          )}
          read={(id, value) => ({
            id,
            label: value('label'),
            who: value('who') === 'buyer' ? 'buyer' : 'attendee',
            required: !!value('required'),
          })}
        />
      ),
      agenda: (
        <Items
          items={sessions}
          change={(next) => setSessions(next.sort((a, b) => a.start.localeCompare(b.start)))}
          ended={ended}
          hint={m.prototype_sessions_hint()}
          add={m.prototype_session_add()}
          title={(session) => session.title}
          detail={({ start, end, room }) =>
            [`${start}–${end}`, !online && room].filter(Boolean).join(' · ')
          }
          fields={(session) => (
            <>
              <Field
                label={m.prototype_session_title()}
                name="title"
                defaultValue={session?.title}
              />
              <div className="grid grid-cols-2 gap-4">
                <Field
                  label={m.prototype_session_start()}
                  type="time"
                  name="start"
                  defaultValue={session?.start}
                />
                <Field
                  label={m.prototype_session_end()}
                  type="time"
                  name="end"
                  defaultValue={session?.end}
                />
              </div>
              {!online && (
                <Field
                  label={m.prototype_session_room()}
                  name="room"
                  required={false}
                  defaultValue={session?.room}
                />
              )}
            </>
          )}
          read={(id, value) => {
            const start = value('start')
            const end = value('end')
            if (start >= end) return m.prototype_session_order()
            return { id, title: value('title'), start, end, room: value('room') }
          }}
        />
      ),
      attendees: (
        <Attendees
          people={attendees}
          online={online}
          ended={ended}
          toggle={(id) =>
            setRegistrations(
              registrations.map((person) =>
                person.id === id ? { ...person, checkedIn: !person.checkedIn } : person,
              ),
            )
          }
        />
      ),
    },
  }
}

function Field({
  label,
  name,
  ...props
}: ComponentProps<typeof Input> & { label: string; name: string }) {
  const id = `section-${name}`
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={name} required pattern={props.type ? undefined : '.*\\S.*'} {...props} />
    </div>
  )
}

function Items<T extends { id: string }>({
  items,
  change,
  ended,
  hint,
  add,
  title,
  detail,
  removable,
  fields,
  read,
}: {
  items: T[]
  change: (items: T[]) => void
  ended: boolean
  hint: string
  add: string
  title: (item: T) => string
  detail: (item: T) => string
  removable?: (item: T) => boolean
  fields: (item?: T) => ReactNode
  read: (id: string, value: (name: string) => string) => T | string
}) {
  function editor(item?: T) {
    if (ended) return null
    return (
      <Editor
        title={item ? m.ticket_types_edit_title({ name: title(item) }) : add}
        editing={!!item}
        remove={
          item && (!removable || removable(item))
            ? () => change(items.filter((row) => row.id !== item.id))
            : undefined
        }
        save={(form) => {
          const next = read(item?.id ?? crypto.randomUUID(), (name) =>
            String(form.get(name) ?? '').trim(),
          )
          if (typeof next === 'string') return next
          change(item ? items.map((row) => (row.id === item.id ? next : row)) : [...items, next])
          return undefined
        }}
      >
        {fields(item)}
      </Editor>
    )
  }
  return (
    <div className="space-y-4">
      {!ended && <p className="text-sm text-muted-foreground">{hint}</p>}
      {ended && !items.length && (
        <p className="text-sm text-muted-foreground">{m.prototype_section_empty()}</p>
      )}
      {!!items.length && (
        <ul className="divide-y border-y">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-4">
              <div className="min-w-0 space-y-1 wrap-anywhere">
                <p className="font-semibold">{title(item)}</p>
                <p className="text-sm tabular-nums text-muted-foreground">{detail(item)}</p>
              </div>
              <div className="shrink-0">{editor(item)}</div>
            </li>
          ))}
        </ul>
      )}
      {editor()}
    </div>
  )
}

function Editor({
  title,
  editing,
  children,
  remove,
  save,
}: {
  title: string
  editing: boolean
  children: ReactNode
  remove: (() => void) | undefined
  save: (form: FormData) => string | undefined
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setError(undefined)
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="outline" size="sm" aria-label={title}>
            <Pencil />
            {m.ticket_types_edit()}
          </Button>
        ) : (
          <Button>
            <Plus />
            {title}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-h-[95dvh] overflow-y-auto">
        <DialogTitle>
          <span className="block pr-5 wrap-anywhere">{title}</span>
        </DialogTitle>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            const problem = save(new FormData(event.currentTarget))
            if (problem) setError(problem)
            else setOpen(false)
          }}
        >
          {children}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            {remove && (
              <div className="mr-auto">
                <Button type="button" variant="ghost" onClick={remove}>
                  {m.prototype_remove()}
                </Button>
              </div>
            )}
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {m.prototype_cancel()}
              </Button>
            </DialogClose>
            <Button type="submit">{m.events_save()}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Attendees({
  people,
  online,
  ended,
  toggle,
}: {
  people: (ReturnType<typeof sampleRegistrations>[number] & { ticket: string })[]
  online: boolean
  ended: boolean
  toggle: (id: string) => void
}) {
  const [search, setSearch] = useState('')
  if (!people.length)
    return <p className="text-sm text-muted-foreground">{m.prototype_attendees_empty()}</p>
  const visible = people.filter(({ name, email }) =>
    `${name} ${email}`.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const checkedIn = people.filter((person) => person.checkedIn).length
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <output className="font-semibold tabular-nums">
          {online
            ? m.attendees_count({ registered: people.length })
            : m.attendees_attendance({ checkedIn, active: people.length })}
        </output>
        <div className="w-full sm:max-w-xs">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={m.attendees_search()}
            placeholder={m.attendees_search_placeholder()}
          />
        </div>
      </div>
      {online && <p className="text-sm text-muted-foreground">{m.prototype_attendees_online()}</p>}
      {!visible.length && <p className="wrap-anywhere">{m.attendees_search_empty({ search })}</p>}
      <ul className="divide-y border-y">
        {visible.map(({ id, name, email, ticket, checkedIn }) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 wrap-anywhere">
              <p className="font-semibold">{name}</p>
              <p className="text-sm text-muted-foreground">
                {email} · {ticket}
              </p>
            </div>
            {!online &&
              (checkedIn ? (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-sm font-semibold text-success">
                    <Check size={16} />
                    {m.attendees_attendance_checked_in()}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={m.attendees_undo_check_in_label({ name })}
                    onClick={() => toggle(id)}
                  >
                    <Undo2 />
                    {m.attendees_undo_check_in()}
                  </Button>
                </div>
              ) : ended ? (
                <span className="text-sm text-muted-foreground">
                  {m.attendees_attendance_not_checked_in()}
                </span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={m.attendees_check_in_label({ name })}
                  onClick={() => toggle(id)}
                >
                  {m.attendees_check_in()}
                </Button>
              ))}
          </li>
        ))}
      </ul>
    </div>
  )
}
