import { CalendarDays } from 'lucide-react'
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { Temporal } from 'temporal-polyfill'
import { Field } from '#/components/text-field'
import { Calendar } from '#/components/ui/calendar'
import { Input } from '#/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent } from '#/components/ui/popover'
import { formatDate, heldDate, readDate, readTime } from '#/lib/typed-date'
import { m } from '#/paraglide/messages'

/** A form field holding text, as `fieldProps` names it. */
interface Held {
  name: string
  error: string | null
  value: string
  onChange: (value: string) => void
  /** The value is final for now: the field was left, or it was picked or entered. */
  onSettled?: () => void
}

/** What is wrong with the text a date field holds, if anything. Blank is not a mistake yet. */
export const dateMistake = (value: string) =>
  value.trim() && !heldDate(value) ? m.date_invalid() : null

/** What is wrong with the text a time field holds, if anything. Blank is not a mistake yet. */
export const timeMistake = (value: string) =>
  value.trim() && !readTime(value) ? m.time_invalid() : null

/**
 * A date with its calendar and a time with its list of half hours, both of which also take typing.
 * `date.value` is `YYYY-MM-DD` and `time.value` `HH:mm`, or what was typed while it can't be read.
 */
export function DateTimeField({
  label,
  timeLabel,
  hint,
  required,
  date,
  time,
  range,
  min,
  today,
}: {
  label: string
  /** Names the time for screen readers; `label` names the date. */
  timeLabel: string
  hint?: ReactNode
  required?: boolean
  date: Held
  time: Held
  /** The days to highlight, as date fields hold them. */
  range: { start: string; end: string }
  /** The first day to offer, as a date field holds it. A date typed without a year comes after it. */
  min?: string
  today: Temporal.PlainDate
}) {
  // What is being typed, until its field is left.
  const [typedDate, setTypedDate] = useState<string | null>(null)
  const [typedTime, setTypedTime] = useState<string | null>(null)
  const dateError = date.error ?? (typedDate === null ? dateMistake(date.value) : null)
  const timeError = time.error ?? (typedTime === null ? timeMistake(time.value) : null)
  return (
    <Field
      name={date.name}
      label={label}
      hint={hint}
      error={dateError ?? timeError}
      required={required}
    >
      {(control) => (
        <div className="flex">
          <div className="relative min-w-0 flex-1">
            <DateInput
              {...control}
              aria-invalid={dateError ? true : undefined}
              held={date}
              typed={typedDate}
              onTyped={setTypedDate}
              range={range}
              min={min}
              today={today}
            />
          </div>
          <div className="w-20 shrink-0">
            <TimeInput
              {...control}
              id={time.name}
              name={time.name}
              aria-label={timeLabel}
              aria-invalid={timeError ? true : undefined}
              held={time}
              typed={typedTime}
              onTyped={setTypedTime}
            />
          </div>
        </div>
      )}
    </Field>
  )
}

type PickerInputProps = Pick<
  ComponentProps<'input'>,
  'id' | 'name' | 'required' | 'aria-label' | 'aria-invalid' | 'aria-describedby'
> & {
  held: Held
  typed: string | null
  onTyped: (text: string | null) => void
}

/** An input that keeps the focus while what it opens is used by mouse or touch. */
function usePicker({ held, onTyped }: Pick<PickerInputProps, 'held' | 'onTyped'>) {
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  function settle() {
    onTyped(null)
    held.onSettled?.()
  }
  return {
    open,
    setOpen,
    /** Takes `value` from the picker, and goes back to the input. */
    pick: (value: string) => {
      // Rendered first: a closing calendar still gives the picked day the focus.
      flushSync(() => {
        held.onChange(value)
        settle()
        setOpen(false)
      })
      input.current?.focus()
    },
    input: {
      ref: input,
      autoComplete: 'off',
      role: 'combobox',
      'aria-expanded': open,
      onClick: () => {
        if (open) return
        setOpen(true)
        input.current?.select()
      },
      onBlur: settle,
    },
    /** Enter writes out what was typed; with nothing open it submits the form, as in any field. */
    closeOnEnter: (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !open) return
      event.preventDefault()
      settle()
      setOpen(false)
    },
    content: {
      onOpenAutoFocus: (event: Event) => event.preventDefault(),
      onCloseAutoFocus: (event: Event) => event.preventDefault(),
      onEscapeKeyDown: () => input.current?.focus(),
      onInteractOutside: (event: Event) => {
        if (event.target === input.current) event.preventDefault()
      },
      onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault(),
    },
  }
}

// The calendar works in the browser's own dates. Noon, because some zones skip a midnight.
const toCalendar = ({ year, month, day }: Temporal.PlainDate) => new Date(year, month - 1, day, 12)
const heldForCalendar = (value: string) => {
  const date = heldDate(value)
  return date ? toCalendar(date) : undefined
}

function DateInput({
  held,
  typed,
  onTyped,
  range,
  min,
  today,
  ...control
}: PickerInputProps & {
  range: { start: string; end: string }
  min: string | undefined
  today: Temporal.PlainDate
}) {
  const picker = usePicker({ held, onTyped })
  const calendar = useRef<HTMLDivElement>(null)
  const openForKeyboard = useRef(false)
  const value = heldDate(held.value)

  // The one day in the tab order: the selected day when it is on show.
  const focusDay = () =>
    calendar.current?.querySelector<HTMLElement>('[role=gridcell] [tabindex="0"]')?.focus()

  return (
    <Popover open={picker.open} onOpenChange={picker.setOpen}>
      <CalendarDays
        aria-hidden
        className="pointer-events-none absolute top-3 left-3 z-20 size-4 text-muted-foreground"
      />
      <PopoverAnchor asChild>
        <Input
          {...control}
          {...picker.input}
          joined="left"
          className="pl-9"
          aria-haspopup="dialog"
          value={typed ?? (value ? formatDate(value) : held.value)}
          onChange={({ target: { value: text } }) => {
            onTyped(text)
            const from = (min === undefined ? null : heldDate(min)) ?? today
            held.onChange(readDate(text, from)?.toString() ?? text)
            picker.setOpen(true)
          }}
          onKeyDown={(event) => {
            picker.closeOnEnter(event)
            if (event.key !== 'ArrowDown') return
            event.preventDefault()
            if (picker.open) focusDay()
            else {
              openForKeyboard.current = true
              picker.setOpen(true)
            }
          }}
        />
      </PopoverAnchor>
      <PopoverContent
        {...picker.content}
        ref={calendar}
        aria-label={m.calendar_choose_date()}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (openForKeyboard.current) focusDay()
          openForKeyboard.current = false
        }}
      >
        {/* Keyed, so that typing another date goes to its month again. */}
        <DayPicker
          key={held.value}
          {...{ value: held.value, range, min, today }}
          onPick={picker.pick}
        />
      </PopoverContent>
    </Popover>
  )
}

function DayPicker({
  value,
  range,
  min,
  today,
  onPick,
}: {
  value: string
  range: { start: string; end: string }
  min: string | undefined
  today: Temporal.PlainDate
  onPick: (date: string) => void
}) {
  const selected = heldForCalendar(value)
  const first = min === undefined ? undefined : heldForCalendar(min)
  const start = heldForCalendar(range.start)
  const end = heldForCalendar(range.end)
  const [month, setMonth] = useState(selected ?? first ?? toCalendar(today))
  return (
    <Calendar
      mode="single"
      required
      selected={selected}
      onSelect={(day) =>
        onPick(
          new Temporal.PlainDate(day.getFullYear(), day.getMonth() + 1, day.getDate()).toString(),
        )
      }
      month={month}
      onMonthChange={setMonth}
      today={toCalendar(today)}
      disabled={first && { before: first }}
      modifiers={
        start && end && start < end
          ? {
              range_start: start,
              range_middle: { after: start, before: end },
              range_end: end,
            }
          : {}
      }
    />
  )
}

const halfHours = Array.from(
  { length: 48 },
  (_, half) => `${String(Math.floor(half / 2)).padStart(2, '0')}:${half % 2 ? '30' : '00'}`,
)

function TimeInput({ held, typed, onTyped, ...control }: PickerInputProps) {
  const picker = usePicker({ held, onTyped })
  const listId = useId()
  const optionId = (index: number) => `${listId}-${index}`
  // The option the arrow keys are on. Without one, Enter keeps what was typed.
  const [active, setActive] = useState<number | null>(null)
  const time = readTime(held.value)
  const nearest = time ? Number(time.slice(0, 2)) * 2 + (time.slice(3) < '30' ? 0 : 1) : -1

  function onKeyDown(event: KeyboardEvent) {
    const option = active === null ? undefined : halfHours[active]
    if (event.key === 'Enter' && picker.open && option) {
      event.preventDefault()
      picker.pick(option)
      setActive(null)
      return
    }
    picker.closeOnEnter(event)
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (!picker.open) return picker.setOpen(true)
    const from = active ?? nearest
    // Up from 18:45 is the 18:30 it follows.
    const up = active === null && halfHours[nearest] !== time ? from : from - 1
    const next = event.key === 'ArrowDown' ? from + 1 : up
    setActive(Math.min(Math.max(next, 0), halfHours.length - 1))
  }

  return (
    <Popover
      open={picker.open}
      onOpenChange={(open) => {
        picker.setOpen(open)
        setActive(null)
      }}
    >
      <PopoverAnchor asChild>
        <Input
          {...control}
          {...picker.input}
          joined="right"
          aria-haspopup="listbox"
          aria-controls={picker.open ? listId : undefined}
          aria-activedescendant={picker.open && active !== null ? optionId(active) : undefined}
          value={typed ?? held.value}
          onChange={({ target: { value: text } }) => {
            onTyped(text)
            held.onChange(readTime(text) ?? text)
            setActive(null)
            picker.setOpen(true)
          }}
          onKeyDown={onKeyDown}
        />
      </PopoverAnchor>
      <PopoverContent
        {...picker.content}
        align="end"
        role="listbox"
        id={listId}
        aria-label={control['aria-label']}
      >
        <TimeOptions
          highlighted={active ?? nearest}
          time={time}
          optionId={optionId}
          onPick={(option) => {
            picker.pick(option)
            setActive(null)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function TimeOptions({
  highlighted,
  time,
  optionId,
  onPick,
}: {
  highlighted: number
  time: string | null
  optionId: (index: number) => string
  onPick: (time: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const option = list.current?.children[highlighted]
    if (!list.current || !(option instanceof HTMLElement)) return
    // Not scrollIntoView, which would scroll the page as well.
    list.current.scrollTop =
      option.offsetTop - (list.current.clientHeight - option.offsetHeight) / 2
  }, [highlighted])
  return (
    <div ref={list} role="presentation" className="relative max-h-66 w-32 overflow-y-auto p-1.5">
      {halfHours.map((option, index) => (
        // biome-ignore lint/a11y/useKeyWithClickEvents: the input takes the keys.
        <div
          key={option}
          id={optionId(index)}
          role="option"
          tabIndex={-1}
          aria-selected={option === time}
          data-highlighted={index === highlighted || undefined}
          className="flex min-h-9 cursor-pointer items-center rounded-md px-3 text-sm tabular-nums select-none hover:bg-accent aria-selected:font-bold aria-selected:text-success data-highlighted:bg-accent"
          onClick={() => onPick(option)}
        >
          {option}
        </div>
      ))}
    </div>
  )
}
