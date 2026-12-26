import { cn } from 'cn'
import { Globe } from 'lucide-react'
import { useState } from 'react'
import { Field } from '#/components/text-field'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/components/ui/command'
import { fieldStyles } from '#/components/ui/field-styles'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { cityOf, describeZone, offsetAt, searchZones } from '#/lib/time-zones'
import { m } from '#/paraglide/messages'

/** Shows a time zone's city and offset, and opens a search over all of them. */
export function TimeZoneField({
  value,
  wallClock,
  onChange,
  required,
  ...field
}: {
  name: string
  label: string
  error?: string | null
  required?: boolean
  value: string
  /** The time (`YYYY-MM-DDTHH:mm`) whose offsets to show, or anything else for the ones now. */
  wallClock: string
  onChange: (timeZone: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Field {...field} required={required}>
      {({ required, name: _, ...control }) => (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              {...control}
              type="button"
              role="combobox"
              aria-expanded={open}
              aria-required={required}
              className={cn(fieldStyles, 'flex h-10 items-center gap-2 text-left')}
            >
              <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{cityOf(value)}</span>{' '}
              <span className="text-muted-foreground">{offsetAt(value, wallClock)}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent aria-label={field.label} className="w-(--radix-popover-trigger-width)">
            <TimeZoneSearch
              label={field.label}
              value={value}
              wallClock={wallClock}
              onPick={(timeZone) => {
                onChange(timeZone)
                setOpen(false)
              }}
            />
          </PopoverContent>
        </Popover>
      )}
    </Field>
  )
}

function TimeZoneSearch({
  label,
  value,
  wallClock,
  onPick,
}: {
  label: string
  value: string
  wallClock: string
  onPick: (timeZone: string) => void
}) {
  const [search, setSearch] = useState('')
  // The current zone comes first. The browser may not list it: an Event keeps the name it was given.
  const [zones] = useState(() =>
    [value, ...Intl.supportedValuesOf('timeZone').filter((zone) => zone !== value)].map((zone) =>
      describeZone(zone, wallClock),
    ),
  )
  return (
    <Command label={label} shouldFilter={false} defaultValue={value}>
      <CommandInput placeholder={m.time_zone_search()} value={search} onValueChange={setSearch} />
      <CommandList label={label}>
        <CommandEmpty>{m.time_zone_none()}</CommandEmpty>
        {searchZones(zones, search).map(({ timeZone, city, region, offset }) => (
          <CommandItem key={timeZone} value={timeZone} onSelect={() => onPick(timeZone)}>
            <span className="min-w-0 flex-1 truncate">
              <span className={cn(timeZone === value && 'font-bold text-success')}>{city}</span>{' '}
              <span className="text-muted-foreground">{region}</span>
            </span>{' '}
            <span className="text-muted-foreground">{offset}</span>
          </CommandItem>
        ))}
      </CommandList>
    </Command>
  )
}
