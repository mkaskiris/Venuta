import { Link, useMatches } from '@tanstack/react-router'
import {
  CalendarDays,
  Image,
  LayoutGrid,
  ListOrdered,
  Menu,
  MessageCircleQuestionMark,
  Mic,
  Text,
  Ticket,
  TicketPercent,
  Users,
} from 'lucide-react'
import { type ComponentProps, useState } from 'react'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '#/components/ui/dialog'
import { m } from '#/paraglide/messages'

export const sections = {
  overview: {
    routeId: '/orgs/$orgSlug_/events/$slug/',
    to: '/orgs/$orgSlug/events/$slug',
    label: m.events_section_overview,
    icon: LayoutGrid,
  },
  details: {
    routeId: '/orgs/$orgSlug_/events/$slug/details',
    to: '/orgs/$orgSlug/events/$slug/details',
    label: m.events_section_details,
    icon: Text,
  },
  media: {
    routeId: '/orgs/$orgSlug_/events/$slug/media',
    to: '/orgs/$orgSlug/events/$slug/media',
    label: m.events_media_title,
    icon: Image,
  },
  speakers: {
    routeId: '/orgs/$orgSlug_/events/$slug/speakers',
    to: '/orgs/$orgSlug/events/$slug/speakers',
    label: m.speakers_title,
    icon: Mic,
  },
  agenda: {
    routeId: '/orgs/$orgSlug_/events/$slug/agenda',
    to: '/orgs/$orgSlug/events/$slug/agenda',
    label: m.agenda_title,
    icon: ListOrdered,
  },
  tickets: {
    routeId: '/orgs/$orgSlug_/events/$slug/tickets',
    to: '/orgs/$orgSlug/events/$slug/tickets',
    label: m.ticket_types_title,
    icon: Ticket,
  },
  questions: {
    routeId: '/orgs/$orgSlug_/events/$slug/questions',
    to: '/orgs/$orgSlug/events/$slug/questions',
    label: m.questions_title,
    icon: MessageCircleQuestionMark,
  },
  promoCodes: {
    routeId: '/orgs/$orgSlug_/events/$slug/promo-codes',
    to: '/orgs/$orgSlug/events/$slug/promo-codes',
    label: m.promo_codes_title,
    icon: TicketPercent,
  },
  attendees: {
    routeId: '/orgs/$orgSlug_/events/$slug/attendees',
    to: '/orgs/$orgSlug/events/$slug/attendees',
    label: m.attendees_title,
    icon: Users,
  },
} as const

type Section = keyof typeof sections
const sectionIds = Object.keys(sections) as Section[]

/** A group of one section shows as that section. */
const groups: { label: () => string; icon: typeof Ticket; items: [Section, ...Section[]] }[] = [
  { ...sections.overview, items: ['overview'] },
  {
    label: m.events_section_event,
    icon: CalendarDays,
    items: ['details', 'media', 'speakers', 'agenda'],
  },
  {
    label: m.events_section_tickets,
    icon: Ticket,
    items: ['tickets', 'questions', 'promoCodes'],
  },
  { ...sections.attendees, items: ['attendees'] },
]

/** The open section of an Event's workspace, or undefined when the URL names none. */
export function useEventSection() {
  const routeId = useMatches({ select: (matches) => matches.at(-1)?.routeId })
  return sectionIds.find((id) => sections[id].routeId === routeId)
}

interface NavigationProps {
  orgSlug: string
  slug: string
  current: Section
}

/** Moves between an Event's sections: tabs on a wide screen, a button opening a sheet on a phone. */
export function EventSections(props: NavigationProps) {
  return (
    <nav aria-label={m.events_sections()}>
      <div className="hidden md:block">
        <SectionTabs {...props} />
      </div>
      <div className="md:hidden">
        {/* Keyed so that Back closes an open sheet. */}
        <SectionSheet key={props.current} {...props} />
      </div>
    </nav>
  )
}

export function SectionLink({
  id,
  orgSlug,
  slug,
  ...props
}: { id: Section; orgSlug: string; slug: string } & Pick<
  ComponentProps<'a'>,
  'aria-current' | 'className' | 'children' | 'onClick'
>) {
  return (
    // Exact, or Overview would be current on every section, but whatever a section filters by.
    <Link
      to={sections[id].to}
      params={{ orgSlug, slug }}
      activeOptions={{ exact: true, includeSearch: false }}
      {...props}
    />
  )
}

function SectionTabs({ orgSlug, slug, current }: NavigationProps) {
  const active = groups.find(({ items }) => items.includes(current))
  return (
    <>
      <div className="flex gap-7 border-b">
        {groups.map((group) => (
          <SectionLink
            key={group.items[0]}
            id={group.items[0]}
            orgSlug={orgSlug}
            slug={slug}
            aria-current={group === active ? 'true' : undefined}
            className="flex min-h-12 items-center gap-2 text-sm font-semibold text-muted-foreground no-underline hover:text-foreground aria-[current]:text-foreground aria-[current]:shadow-[inset_0_-3px_var(--primary)]"
          >
            <group.icon aria-hidden className="size-4" />
            {group.label()}
          </SectionLink>
        ))}
      </div>
      {active && active.items.length > 1 ? (
        <div className="flex gap-1 border-b py-1">
          {active.items.map((id) => (
            <SectionLink
              key={id}
              id={id}
              orgSlug={orgSlug}
              slug={slug}
              className="flex min-h-10 items-center rounded-md px-3 text-sm font-semibold text-muted-foreground no-underline hover:text-foreground aria-[current]:bg-muted aria-[current]:text-foreground"
            >
              {sections[id].label()}
            </SectionLink>
          ))}
        </div>
      ) : null}
    </>
  )
}

function SectionSheet({ orgSlug, slug, current }: NavigationProps) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="flex min-h-12 w-full items-center gap-3 border-y text-left text-sm font-semibold">
        <Menu aria-hidden className="size-4 shrink-0" />
        {m.events_sections()}{' '}
        <span className="ml-auto text-muted-foreground">{sections[current].label()}</span>
      </DialogTrigger>
      <DialogContent placement="bottom" aria-describedby={undefined}>
        <DialogTitle>{m.events_sections()}</DialogTitle>
        <div className="divide-y">
          {groups.map(({ label, items }) => (
            <div key={items[0]} className="py-2">
              {items.length > 1 ? (
                <p className="px-3 py-1 text-xs font-semibold text-muted-foreground">{label()}</p>
              ) : null}
              {items.map((id) => {
                const { icon: Icon, label: name } = sections[id]
                return (
                  <SectionLink
                    key={id}
                    id={id}
                    orgSlug={orgSlug}
                    slug={slug}
                    onClick={() => setOpen(false)}
                    className="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-semibold no-underline hover:bg-muted aria-[current]:bg-primary aria-[current]:text-primary-foreground"
                  >
                    <Icon aria-hidden className="size-4" />
                    {name()}
                  </SectionLink>
                )
              })}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
