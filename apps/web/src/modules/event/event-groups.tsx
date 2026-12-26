import { CalendarDays, MapPin, Ticket, Type } from 'lucide-react'
import type { ReactNode } from 'react'
import { Card, CardContent, CardTitle } from '#/components/ui/card'
import { m } from '#/paraglide/messages'

const groups = {
  about: { title: m.events_group_about, icon: Type },
  when: { title: m.events_group_when, icon: CalendarDays },
  where: { title: m.events_group_where, icon: MapPin },
  tickets: { title: m.events_section_tickets, icon: Ticket },
}

/** An Event's details as one card, in the form and read-only. */
export function EventCard({ children }: { children: ReactNode }) {
  return <Card size="compact">{children}</Card>
}

/** One titled group of an Event's details, ruled off from the one before. */
export function EventGroup({
  group,
  children,
}: {
  group: keyof typeof groups
  children: ReactNode
}) {
  const { title, icon: Icon } = groups[group]
  return (
    <CardContent className="not-first:border-t not-first:pt-(--card-y)">
      <section data-slot="event-group" className="space-y-4">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="grid size-7.5 place-items-center rounded-sm bg-secondary text-secondary-foreground"
          >
            <Icon className="size-4" />
          </span>
          <CardTitle as="h2">{title()}</CardTitle>
        </div>
        {children}
      </section>
    </CardContent>
  )
}
