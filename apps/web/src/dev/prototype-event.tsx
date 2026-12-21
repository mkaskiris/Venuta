import { currencies } from '@venuta/core/rules'
import { cn } from 'cn'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Circle,
  ClipboardList,
  Eye,
  Image,
  ImagePlus,
  LayoutGrid,
  Menu,
  Text,
  Ticket,
  Users,
} from 'lucide-react'
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react'
import Cropper, { type Area } from 'react-easy-crop'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardHeader, StubPanel } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { Textarea } from '#/components/ui/textarea'
import { formatInZone, toInstant, wallClockPattern } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'
import { useSections } from './event-sections'
import { FullImageCrop } from './full-image-crop'

const layouts = [
  { id: 'guided', label: m.prototype_guided },
  { id: 'single', label: m.prototype_single },
  { id: 'draft', label: m.prototype_draft_first },
] as const

const styles = [
  { id: 'fixed', label: m.prototype_fixed },
  { id: 'photo', label: m.prototype_photo },
  { id: 'move', label: m.prototype_move },
  { id: 'resize', label: m.prototype_resize },
] as const

function Choices<T extends string>({
  title,
  options,
  value,
  select,
}: {
  title: string
  options: readonly { id: T; label: () => string }[]
  value: T
  select: (id: T) => void
}) {
  return (
    <fieldset
      className={cn(
        'grid min-w-0 gap-1 rounded-lg border bg-card p-1',
        options.length === 4 ? 'grid-cols-2' : 'grid-cols-3',
      )}
    >
      <legend className="sr-only">{title}</legend>
      {options.map(({ id, label }) => (
        <Button
          key={id}
          size="sm"
          variant={value === id ? 'default' : 'ghost'}
          aria-pressed={value === id}
          onClick={() => select(id)}
        >
          {label()}
        </Button>
      ))}
    </fieldset>
  )
}

// D is the chosen layout. Keep A–C stable for future comparisons.
const flows = [
  { id: 'tabs', label: m.flow_tabs },
  { id: 'nested', label: m.flow_nested },
  { id: 'launcher', label: m.flow_launcher },
  { id: 'adaptive', label: m.flow_adaptive },
] as const

const stages = {
  draft: m.events_status_draft,
  published: m.events_status_published,
  day: m.flow_day,
  ended: m.flow_ended,
}
const sections = {
  overview: m.org_overview_link,
  details: m.flow_details,
  media: m.flow_media,
  tickets: m.events_public_tickets,
  registration: m.flow_registration,
  agenda: m.flow_agenda,
  attendees: m.attendees_title,
}
type Section = keyof typeof sections
const icons = {
  overview: LayoutGrid,
  details: Text,
  media: Image,
  tickets: Ticket,
  registration: ClipboardList,
  agenda: CalendarDays,
  attendees: Users,
}
const groups = [
  { label: m.flow_event_page, items: ['details', 'media', 'agenda'] },
  { label: m.flow_admission, items: ['tickets', 'registration'] },
] as const
type NavProps = { page: Section; go: (page: Section) => void; draft: boolean }

function Tabs({ page, go }: NavProps) {
  const tabs = [
    { label: m.org_overview_link, icon: LayoutGrid, items: ['overview'] },
    { label: m.flow_event, icon: CalendarDays, items: ['details', 'media', 'agenda'] },
    { label: m.events_public_tickets, icon: Ticket, items: ['tickets', 'registration'] },
    { label: m.attendees_title, icon: Users, items: ['attendees'] },
  ] satisfies { label: () => string; icon: typeof Ticket; items: Section[] }[]
  const active = tabs.find(({ items }) => items.some((id) => id === page))
  const sublabels = {
    ...sections,
    tickets: m.ticket_types_title,
    registration: m.flow_questions_tab,
  }
  return (
    <nav
      aria-label={m.flow_sections()}
      className="sticky top-0 z-20 min-w-0 border-b bg-background"
    >
      <div className="hidden justify-between gap-2 lg:flex">
        {(Object.keys(sections) as Section[]).map((id) => {
          const Icon = icons[id]
          return (
            <button
              key={id}
              type="button"
              aria-current={page === id ? 'page' : undefined}
              onClick={() => go(id)}
              className="flex min-h-12 cursor-pointer items-center gap-2 border-b-2 border-transparent px-1 text-sm font-semibold text-muted-foreground hover:text-foreground aria-current:border-primary aria-current:text-foreground"
            >
              <Icon size={17} />
              {sections[id]()}
            </button>
          )
        })}
      </div>
      <div className="lg:hidden">
        <div className="grid grid-cols-4">
          {tabs.map((tab) => {
            const Icon = tab.icon
            return (
              <button
                key={tab.items[0]}
                type="button"
                aria-current={active === tab ? 'page' : undefined}
                onClick={() => go(tab.items[0] ?? 'overview')}
                className="grid min-h-14 cursor-pointer place-items-center gap-1 border-b-2 border-transparent py-2 text-xs font-semibold text-muted-foreground aria-current:border-primary aria-current:text-primary"
              >
                <Icon size={19} />
                {tab.label()}
              </button>
            )
          })}
        </div>
        {active && active.items.length > 1 && (
          <div className="flex gap-1 border-t py-1">
            {active.items.map((id) => (
              <button
                type="button"
                key={id}
                aria-current={page === id ? 'page' : undefined}
                onClick={() => go(id)}
                className="min-h-11 flex-1 cursor-pointer rounded-md text-sm font-semibold text-muted-foreground aria-current:bg-muted aria-current:text-foreground"
              >
                {sublabels[id]()}
              </button>
            ))}
          </div>
        )}
      </div>
    </nav>
  )
}

const placements = [
  { id: 'bottom', label: m.flow_bottom },
  { id: 'top', label: m.flow_top },
  { id: 'side', label: m.flow_side },
] as const

function Nested({ page, go, draft, bottomOnly = false }: NavProps & { bottomOnly?: boolean }) {
  const sheet = useRef<HTMLDialogElement>(null)
  const [position, setPosition] = useState(() =>
    bottomOnly
      ? 'bottom'
      : (placements.find((p) => p.id === new URLSearchParams(location.search).get('sheet'))?.id ??
        'bottom'),
  )
  function close() {
    sheet.current?.close()
  }
  function link(id: Section) {
    const Icon = icons[id]
    return (
      <button
        type="button"
        key={id}
        aria-current={id === page ? 'page' : undefined}
        onClick={() => {
          close()
          go(id)
        }}
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-sm font-semibold hover:bg-muted aria-current:bg-primary aria-current:text-primary-foreground"
      >
        <Icon size={16} />
        {sections[id]()}
      </button>
    )
  }
  return (
    <nav aria-label={m.flow_sections()} className="sticky top-0 z-40 bg-background lg:top-4">
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-3 border-b py-2 font-semibold lg:hidden"
        aria-haspopup="dialog"
        onClick={() => sheet.current?.showModal()}
      >
        <Menu size={18} /> {m.flow_sections()}{' '}
        <span className="ml-auto text-sm text-muted-foreground">{sections[page]()}</span>
      </button>
      <dialog
        ref={sheet}
        aria-label={m.flow_sections()}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent text-foreground backdrop:bg-black/60 open:flex"
      >
        <button
          type="button"
          className="absolute inset-0"
          aria-label={m.prototype_cancel()}
          onClick={close}
        />
        <div
          className={cn(
            'relative flex min-h-0 flex-col border bg-background shadow-xl',
            position === 'bottom' &&
              'mt-auto max-h-[88dvh] w-full rounded-t-2xl pb-[env(safe-area-inset-bottom)]',
            position === 'top' &&
              'mb-auto max-h-[88dvh] w-full rounded-b-2xl pt-[env(safe-area-inset-top)]',
            position === 'side' &&
              'h-full w-[min(86vw,22rem)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]',
          )}
        >
          <div className="flex items-center justify-between px-4 py-2">
            <h3 className="text-xl">{m.flow_sections()}</h3>
            <Button variant="ghost" onClick={close}>
              {m.prototype_cancel()}
            </Button>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-3">
            {link('overview')}
            {groups.map(({ label, items }) => (
              <div key={items[0]} className="mt-2 border-t pt-2">
                <p className="px-3 py-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {label()}
                </p>
                {items.map(link)}
              </div>
            ))}
            {!draft && link('attendees')}
          </div>
          {!bottomOnly && (
            <div className="border-t p-3">
              <Choices
                title={m.flow_sheet()}
                options={placements}
                value={position}
                select={(value) => {
                  setPosition(value)
                  const url = new URL(location.href)
                  url.searchParams.set('sheet', value)
                  history.replaceState(history.state, '', url)
                }}
              />
            </div>
          )}
        </div>
      </dialog>
      <div className="hidden space-y-3 lg:block">
        {link('overview')}
        {groups.map(({ label, items }) => (
          <details key={items[0]} open className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {label()}
              <ChevronRight size={15} className="group-open:rotate-90" />
            </summary>
            <div className="ml-3 space-y-1 border-l pl-2">{items.map(link)}</div>
          </details>
        ))}
        {!draft && link('attendees')}
      </div>
    </nav>
  )
}

export default function PrototypeEvent() {
  return new URLSearchParams(window.location.search).has('images') ? <ImagePlayground /> : <Setup />
}

function PrototypeSwitcher({
  flow,
  change,
}: {
  flow: (typeof flows)[number]['id']
  change: (flow: (typeof flows)[number]['id']) => void
}) {
  const index = flows.findIndex((item) => item.id === flow)
  function cycle(direction: number) {
    const next = (index + direction + flows.length) % flows.length
    const url = new URL(window.location.href)
    url.searchParams.set('variant', 'ABCD'.charAt(next))
    window.history.replaceState(window.history.state, '', url)
    change(flows[next]?.id ?? 'launcher')
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        document.querySelector('dialog[open],[role="dialog"]') ||
        (e.target instanceof Element &&
          e.target.closest(
            'input,textarea,select,[contenteditable],.reactEasyCrop_Container,[aria-label^="Crop selection"]',
          ))
      )
        return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        cycle(e.key === 'ArrowLeft' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="fixed bottom-[max(.75rem,env(safe-area-inset-bottom))] left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-gold/60 bg-black px-2 py-1 text-sm font-bold text-white shadow-xl">
      <button
        type="button"
        className="grid size-11 cursor-pointer place-items-center text-gold"
        aria-label={m.flow_prev()}
        onClick={() => cycle(-1)}
      >
        <ArrowLeft size={18} />
      </button>
      <span className="min-w-28 text-center" aria-live="polite">
        {'ABCD'.charAt(index)} · {flows[index]?.label()}
      </span>
      <button
        type="button"
        className="grid size-11 cursor-pointer place-items-center text-gold"
        aria-label={m.flow_next()}
        onClick={() => cycle(1)}
      >
        <ArrowRight size={18} />
      </button>
    </div>
  )
}

function AdaptiveNav(props: NavProps) {
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 64rem)').matches)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 64rem)')
    const update = () => setDesktop(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return desktop ? <Tabs {...props} /> : <Nested {...props} bottomOnly />
}

function Setup() {
  const [flow, setFlow] = useState(
    () =>
      flows['ABCD'.indexOf(new URLSearchParams(window.location.search).get('variant') || 'D')]
        ?.id ?? 'adaptive',
  )
  const [stage, setStage] = useState<keyof typeof stages>('draft')
  const [created, setCreated] = useState(() =>
    new URLSearchParams(window.location.search).has('variant'),
  )
  const [listing, setListing] = useState(false)
  const [page, setPage] = useState<Section>(created ? 'overview' : 'details')
  const [fields, setFields] = useState(() => new FormData())
  const cover = usePicker()
  const logo = usePicker()
  const dialog = useRef<HTMLDialogElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const online = fields.get('location') === 'online'
  const currency = String(fields.get('currency') || 'EUR')
  const data = useSections(stage, online, currency)
  const { tickets, questions, sessions, attendees, panels } = data
  const checked = attendees.filter((a) => a.checkedIn).length
  const draft = stage === 'draft'
  const launcher = flow === 'launcher'
  const nested = flow === 'nested'
  const title = String(fields.get('title') || '').trim() || m.prototype_sample_title()
  const editing = !!cover.file || !!logo.file
  const setup = [
    { id: 'details', text: title, done: true },
    {
      id: 'media',
      text: editing
        ? m.flow_pending()
        : cover.result || logo.result
          ? m.flow_added()
          : m.flow_optional(),
      done: !!(cover.result || logo.result) && !editing,
    },
    { id: 'tickets', text: tickets.map((t) => t.name).join(', '), done: true },
    {
      id: 'registration',
      text: questions.length ? m.flow_questions({ count: questions.length }) : m.flow_optional(),
      done: questions.length > 0,
    },
    {
      id: 'agenda',
      text: sessions.length ? m.flow_sessions({ count: sessions.length }) : m.flow_optional(),
      done: sessions.length > 0,
    },
  ] satisfies { id: Section; text: string; done: boolean }[]
  function go(section: Section) {
    setPage(section)
    top.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }
  function simulate(value: string) {
    const selected = Object.keys(stages).find((key) => key === value)
    if (selected) setStage(selected as keyof typeof stages)
    go('overview')
  }
  const openPreview = (
    <Button size="sm" variant="outline" onClick={() => dialog.current?.showModal()}>
      <Eye />
      {m.prototype_preview()}
    </Button>
  )
  const subtitle = {
    tabs: m.flow_tabs_hint,
    nested: m.flow_nested_hint,
    launcher: m.flow_launcher_hint,
    adaptive: m.flow_adaptive_hint,
  }
  const stageAction = stage === 'day' && !online ? m.flow_checkin() : m.flow_view_attendees()
  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-8">
      {listing && (
        <section className="mx-auto max-w-3xl space-y-5 py-6">
          <p className="text-sm text-muted-foreground">
            {m.prototype_sample_org()} · {m.prototype_note()}
          </p>
          <PosterHeadline size="compact">{m.events_title()}</PosterHeadline>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-4 border-y py-5 text-left hover:bg-muted"
            onClick={() => {
              setListing(false)
              window.scrollTo(0, 0)
            }}
          >
            <CalendarDays className="shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-lg">{title}</strong>
              <span className="text-sm text-muted-foreground">
                {stages[stage]()} · {sections[page]()}
              </span>
            </span>
            <ChevronRight size={20} />
          </button>
        </section>
      )}
      <div hidden={listing}>
        <div
          tabIndex={-1}
          ref={top}
          className="flex flex-wrap items-center justify-between gap-3 border-b py-4 outline-none"
        >
          <PrototypeSwitcher flow={flow} change={setFlow} />
          {created ? (
            <button
              type="button"
              className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold hover:underline"
              onClick={() => {
                setListing(true)
                window.scrollTo(0, 0)
              }}
            >
              <ArrowLeft size={18} />
              {m.events_title()}
            </button>
          ) : (
            <span className="text-sm text-muted-foreground">{m.prototype_note()}</span>
          )}
          {created ? (
            <Label>
              {m.flow_simulate()}
              <NativeSelect value={stage} onChange={(e) => simulate(e.target.value)}>
                {Object.entries(stages).map(([id, label]) => (
                  <NativeSelectOption key={id} value={id}>
                    {label()}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Label>
          ) : null}
        </div>
        <header
          className={cn(
            'flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:py-7',
            !created && 'mx-auto max-w-2xl',
          )}
        >
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              {created ? stages[stage]() : m.flow_basics()}
            </p>
            <PosterHeadline size="compact">{created ? title : m.events_new_title()}</PosterHeadline>
            {!created && <p className="text-sm text-muted-foreground">{subtitle[flow]()}</p>}
          </div>
          {created && (
            <div className="flex flex-wrap gap-2">
              {openPreview}
              {nested && draft && page !== 'overview' && (
                <Button size="sm" onClick={() => go('overview')}>
                  {m.flow_review()}
                </Button>
              )}
            </div>
          )}
        </header>
        <div
          className={cn(
            'grid items-start gap-4 sm:gap-6',
            created && nested && 'lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-12',
            !created && 'mx-auto max-w-2xl',
          )}
        >
          {created && flow === 'adaptive' && <AdaptiveNav page={page} go={go} draft={draft} />}
          {created && flow === 'tabs' && <Tabs page={page} go={go} draft={draft} />}
          {created && nested && <Nested key={page} page={page} go={go} draft={draft} />}
          <div
            className={cn(
              'min-w-0 space-y-5',
              launcher && page !== 'overview' && 'mx-auto w-full max-w-3xl',
            )}
          >
            {created && launcher && page !== 'overview' && (
              <Button variant="ghost" size="sm" onClick={() => go('overview')}>
                <ArrowLeft />
                {m.org_overview_link()}
              </Button>
            )}
            {created && <h2 className="text-3xl">{sections[page]()}</h2>}
            <div hidden={page !== 'details'}>
              <Details single update={setFields} next={() => go('media')} compact={!created} />
            </div>
            {page === 'media' && (
              <div className="grid items-start gap-6 md:grid-cols-[2fr_1fr]">
                <Picker slot="cover" picker={cover} title={m.prototype_event_cover()} />
                <Picker slot="square" picker={logo} title={m.prototype_square()} />
              </div>
            )}
            {page in panels && panels[page as keyof typeof panels]}
            {page === 'overview' &&
              (draft ? (
                <div className="space-y-5">
                  <p className="text-sm text-muted-foreground">
                    {tickets.length === 1 && tickets[0]?.price === 0
                      ? m.flow_ready()
                      : m.flow_review_hint()}
                  </p>
                  {!launcher && (
                    <div className="divide-y rounded-lg border">
                      {setup.map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          onClick={() => go(item.id)}
                          className="flex w-full cursor-pointer items-center gap-3 p-4 text-left hover:bg-muted"
                        >
                          {item.done ? (
                            <CheckCircle2 size={18} className="shrink-0 text-primary" />
                          ) : (
                            <Circle size={18} className="shrink-0 text-muted-foreground" />
                          )}
                          <span className="font-semibold">{sections[item.id]()}</span>
                          <span className="ml-auto truncate text-sm text-muted-foreground">
                            {item.text}
                          </span>
                          <ChevronRight size={16} className="shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm text-muted-foreground">{m.flow_local()}</span>
                    {editing ? (
                      <Button onClick={() => go('media')}>{m.flow_pending()}</Button>
                    ) : (
                      <Button onClick={() => simulate('published')}>
                        {m.flow_publish()}
                        <ArrowRight />
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  <h3 className="text-2xl">
                    {stage === 'ended'
                      ? m.flow_report()
                      : stage === 'day'
                        ? online
                          ? m.flow_online()
                          : m.flow_welcome()
                        : m.flow_open()}
                  </h3>
                  <p className="text-sm text-muted-foreground">{m.flow_sample()}</p>
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    {[
                      [m.flow_registered(), attendees.length],
                      ...(online || stage === 'published'
                        ? [
                            [m.ticket_types_title(), tickets.length],
                            [m.flow_agenda(), sessions.length],
                          ]
                        : [
                            [m.flow_checked(), checked],
                            [
                              stage === 'day' ? m.flow_expected() : m.flow_absent(),
                              attendees.length - checked,
                            ],
                          ]),
                    ].map(([label, value]) => (
                      <div key={label} className="min-w-0 rounded-lg border bg-card p-2 sm:p-4">
                        <p className="text-xs sm:text-sm text-muted-foreground">{label}</p>
                        <strong className="text-4xl tabular-nums">{value}</strong>
                      </div>
                    ))}
                  </div>
                  <Button onClick={() => go('attendees')}>
                    {stageAction}
                    <ArrowRight />
                  </Button>
                </div>
              ))}
            {launcher && page === 'overview' && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ...setup,
                  ...(draft
                    ? []
                    : [
                        {
                          id: 'attendees' as const,
                          text: m.attendees_count({ registered: attendees.length }),
                        },
                      ]),
                ].map((item) => {
                  const Icon = icons[item.id]
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="group grid min-w-0 cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 rounded-lg border bg-card p-5 text-left hover:border-primary sm:grid-cols-[1fr_auto] sm:gap-y-1"
                      onClick={() => go(item.id)}
                    >
                      <Icon className="row-span-2 text-primary sm:row-span-1 sm:mb-4" size={24} />
                      <span className="text-lg font-bold sm:col-span-2 sm:row-start-2">
                        {sections[item.id]()}
                      </span>
                      <ChevronRight
                        size={18}
                        className="row-span-2 text-muted-foreground group-hover:text-primary sm:row-span-1 sm:mb-4"
                      />
                      <span className="truncate text-sm text-muted-foreground sm:col-span-2">
                        {item.text}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
            {(!created || (page !== 'overview' && page !== 'attendees')) && (
              <div className="flex sm:sticky sm:bottom-20 sm:z-10 flex-wrap items-center justify-end gap-2 border-t bg-background py-4">
                {!created ? (
                  <Button
                    onClick={() => {
                      setCreated(true)
                      go('overview')
                    }}
                  >
                    {m.prototype_create_draft()}
                    <ArrowRight />
                  </Button>
                ) : (
                  <Button onClick={() => go('overview')}>{m.prototype_done()}</Button>
                )}
              </div>
            )}
          </div>
        </div>
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs text-muted-foreground">
          {created && draft && (
            <button
              type="button"
              className="cursor-pointer underline"
              onClick={() => {
                setCreated(false)
                go('details')
              }}
            >
              {m.flow_start()}
            </button>
          )}
          <a className="underline" href="?images" target="_blank" rel="noreferrer">
            {m.flow_images()}
          </a>
        </footer>
        <dialog
          ref={dialog}
          aria-label={m.prototype_preview()}
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-auto bg-background text-foreground"
        >
          <div className="mx-auto max-w-6xl px-4 pb-8 sm:px-8">
            <div className="sticky top-0 z-10 mb-6 border-b bg-background py-4">
              <Button variant="outline" onClick={() => dialog.current?.close()}>
                <ArrowLeft />
                {m.prototype_back()}
              </Button>
            </div>
            <EventPreview fields={fields} cover={cover} logo={logo} data={data} />
          </div>
        </dialog>
      </div>
    </main>
  )
}

function ImagePlayground() {
  const [layout, setLayout] = useState<(typeof layouts)[number]['id']>('draft')
  const [draftCreated, setDraftCreated] = useState(false)
  const [live, setLive] = useState(false)
  const [onCover, setOnCover] = useState(false)
  const [fields, setFields] = useState(() => new FormData())
  const cover = usePicker()
  const logo = usePicker()
  const profile = usePicker()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const draftStatus = useRef<HTMLOutputElement>(null)
  const single = layout !== 'guided'
  const draftFirst = layout === 'draft'
  const needsDraft = draftFirst && !draftCreated
  const preview = { fields, cover, logo }
  const openPreview = (
    <Button variant="outline" onClick={() => dialog.current?.showModal()}>
      <Eye />
      {m.prototype_preview()}
    </Button>
  )
  function switchStep(next: boolean) {
    setOnCover(next)
    heading.current?.focus()
    window.scrollTo(0, 0)
  }
  return (
    <main
      className={cn(
        'mx-auto space-y-6 px-4 py-6 sm:px-8',
        !single && !live ? 'max-w-4xl' : 'max-w-7xl',
      )}
    >
      <header className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <PosterHeadline size="compact" tabIndex={-1} ref={heading}>
              {m.events_new_title()}
            </PosterHeadline>
            <p className="text-sm text-muted-foreground">{m.prototype_note()}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Label>
              <input
                type="checkbox"
                checked={live}
                onChange={(event) => setLive(event.target.checked)}
              />
              {m.prototype_live_preview()}
            </Label>
            {openPreview}
          </div>
        </div>
        <Choices title={m.prototype_layout()} options={layouts} value={layout} select={setLayout} />
      </header>
      <div className={cn('grid items-start gap-6', live && 'lg:grid-cols-2 lg:gap-10')}>
        <div
          className={cn(
            'grid min-w-0 items-start gap-6',
            single && !live && 'lg:gap-x-10',
            single && !live && (draftFirst ? 'lg:grid-cols-[3fr_2fr]' : 'lg:grid-cols-[2fr_3fr]'),
          )}
        >
          {!single && (
            <h2 className="grid grid-cols-2 text-sm font-bold uppercase tracking-wider">
              {[m.prototype_details(), m.prototype_cover()].map((step, index) => (
                <span
                  key={step}
                  aria-current={index === (onCover ? 1 : 0) ? 'step' : undefined}
                  className="border-b-2 py-2 text-muted-foreground aria-current:border-primary aria-current:text-foreground"
                >
                  {step}
                </span>
              ))}
            </h2>
          )}
          {(single || onCover) && (
            <div className="min-w-0 space-y-4">
              {draftFirst && (
                <output
                  ref={draftStatus}
                  tabIndex={-1}
                  className={cn(
                    'block scroll-mt-4 rounded-lg bg-muted p-3 text-sm font-semibold',
                    live && 'max-lg:scroll-mt-[37svh]',
                  )}
                >
                  {needsDraft ? m.prototype_draft_hint() : m.prototype_draft_created()}
                </output>
              )}
              <fieldset
                disabled={needsDraft}
                inert={needsDraft && (!!cover.file || !!logo.file)}
                className={cn(
                  'grid min-w-0 items-start gap-6 disabled:opacity-50',
                  !single && !live && 'md:grid-cols-[2fr_1fr]',
                )}
              >
                <Picker title={m.prototype_event_cover()} slot="cover" picker={cover} />
                <div className={cn('min-w-0', (single || live) && 'max-w-xs border-t pt-5')}>
                  <Picker title={m.prototype_square()} slot="square" picker={logo} />
                </div>
              </fieldset>
            </div>
          )}
          <div hidden={!single && onCover} className={cn('min-w-0', draftFirst && 'order-first')}>
            {single && <h2 className="mb-4 text-2xl">{m.events_edit_title()}</h2>}
            <Details single={single} update={setFields} next={() => switchStep(true)} />
            {needsDraft && (
              <div className="mt-4 flex justify-end">
                <Button
                  onClick={() => {
                    setDraftCreated(true)
                    draftStatus.current?.focus({ preventScroll: true })
                    draftStatus.current?.scrollIntoView()
                  }}
                >
                  {m.prototype_create_draft()}
                </Button>
              </div>
            )}
          </div>
          {!needsDraft && (single || onCover) && (
            <div className="col-span-full flex flex-wrap items-center justify-end gap-2 border-t pt-4">
              {!single && (
                <div className="mr-auto">
                  <Button variant="outline" onClick={() => switchStep(false)}>
                    <ArrowLeft />
                    {m.prototype_back_details()}
                  </Button>
                </div>
              )}
              {!single && openPreview}
              {!single && !cover.file && !cover.result && !logo.file && !logo.result && (
                <Button variant="ghost" onClick={() => switchStep(false)}>
                  {m.prototype_skip()}
                </Button>
              )}
              <Button
                disabled={!!cover.file || !!logo.file}
                onClick={() => (single ? dialog.current?.showModal() : switchStep(false))}
              >
                {m.prototype_done()}
              </Button>
            </div>
          )}
        </div>
        {live && (
          <aside className="sticky top-0 z-10 order-first min-w-0 overflow-auto overscroll-contain rounded-lg border bg-card p-3 max-lg:max-h-[35svh] lg:top-4 lg:order-last lg:max-h-[calc(100svh-2rem)] lg:p-5">
            <h2 className="mb-3 text-sm font-bold tracking-wider text-muted-foreground uppercase">
              {m.prototype_live_preview()}
            </h2>
            <EventPreview {...preview} live />
          </aside>
        )}
      </div>
      <details className="border-t pt-4">
        <summary className="w-fit cursor-pointer font-semibold">
          {m.prototype_profile_demo()}
        </summary>
        <div className="mt-4 max-w-sm">
          <Picker title={m.prototype_profile_photo()} slot="profile" picker={profile} />
        </div>
      </details>
      <dialog
        ref={dialog}
        aria-label={m.prototype_preview()}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-auto overscroll-contain bg-background text-foreground"
      >
        <div className="mx-auto max-w-6xl px-4 pb-8 sm:px-8">
          <div className="sticky top-0 z-10 mb-6 flex items-center justify-between gap-2 border-b bg-background py-4">
            <Button variant="outline" onClick={() => dialog.current?.close()}>
              <ArrowLeft />
              {m.prototype_back()}
            </Button>
            <p className="text-sm text-muted-foreground">{m.prototype_note()}</p>
          </div>
          <EventPreview {...preview} />
        </div>
      </dialog>
    </main>
  )
}

function Field({ id, label, children }: { id: string; label: string; children?: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children ?? <Input id={id} name={id} />}
    </div>
  )
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const zoneOptions = [...new Set([zone, ...Intl.supportedValuesOf('timeZone')])].map((value) => (
  <NativeSelectOption key={value}>{value}</NativeSelectOption>
))

function Details({
  compact = false,
  single,
  update,
  next,
}: {
  compact?: boolean
  single: boolean
  update: (data: FormData) => void
  next: () => void
}) {
  const [online, setOnline] = useState(false)
  return (
    <form
      noValidate
      className="@container space-y-4"
      onChange={(event) => update(new FormData(event.currentTarget))}
      onSubmit={(event) => {
        event.preventDefault()
        if (!single) next()
      }}
    >
      <Field id="title" label={m.events_field_title()}>
        <Input id="title" name="title" />
      </Field>
      <div hidden={compact}>
        <Field id="category" label={m.events_field_category()} />
      </div>
      <Field id="description" label={m.events_field_description()}>
        <Textarea id="description" name="description" />
      </Field>
      <div className="grid gap-4 border-t pt-4 @2xl:grid-cols-3">
        <Field id="start" label={m.events_field_starts_at()}>
          <Input id="start" name="start" type="datetime-local" />
          <p className="text-sm text-muted-foreground">{m.events_field_times_hint()}</p>
        </Field>
        <Field id="end" label={m.events_field_ends_at()}>
          <Input id="end" name="end" type="datetime-local" />
        </Field>
        <Field id="zone" label={m.events_field_time_zone()}>
          <NativeSelect id="zone" name="zone" defaultValue={zone}>
            {zoneOptions}
          </NativeSelect>
        </Field>
      </div>
      <div className="grid gap-4 border-t pt-4 @lg:grid-cols-[auto_1fr]">
        <Field id="location" label={m.events_field_location()}>
          <NativeSelect
            id="location"
            name="location"
            onChange={(event) => setOnline(event.target.value === 'online')}
          >
            <NativeSelectOption value="in_person">
              {m.events_location_in_person()}
            </NativeSelectOption>
            <NativeSelectOption value="online">{m.events_location_online()}</NativeSelectOption>
          </NativeSelect>
        </Field>
        {online ? (
          <Field id="url" label={m.events_field_url()}>
            <Input id="url" type="url" />
          </Field>
        ) : (
          <div className="space-y-4">
            <Field id="venue" label={m.events_field_venue_name()} />
            <Field id="address" label={m.events_field_address()}>
              <Textarea id="address" name="address" />
            </Field>
          </div>
        )}
      </div>
      <div hidden={compact} className="space-y-4 border-t pt-4">
        <Field id="currency" label={m.events_field_currency()}>
          <NativeSelect id="currency" defaultValue="EUR">
            {currencies.map((code) => (
              <NativeSelectOption key={code}>{code}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Label>
          <input type="checkbox" />
          {m.events_named_tickets()}
        </Label>
      </div>
      {!single && (
        <div className="flex justify-end">
          <Button type="submit">
            {m.prototype_next()}
            <ArrowRight />
          </Button>
        </div>
      )}
    </form>
  )
}

const formats = {
  cover: { width: 1920, height: 1080, quality: 0.85 },
  square: { width: 1024, height: 1024, quality: 0.9 },
}

function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) {
      setUrl('')
      return
    }
    const value = URL.createObjectURL(blob)
    setUrl(value)
    return () => URL.revokeObjectURL(value)
  }, [blob])
  return url
}

function usePicker() {
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<Blob | null>(null)
  const [selection, setSelection] = useState<Area>()
  const [mode, setMode] = useState<(typeof styles)[number]['id']>('fixed')
  const source = useObjectUrl(file)
  const preview = useObjectUrl(result)
  return {
    file,
    setFile,
    result,
    setResult,
    selection,
    setSelection,
    mode,
    setMode,
    source,
    preview,
  }
}

type PickerState = ReturnType<typeof usePicker>

function PreviewImage({ picker, children }: { picker: PickerState; children: ReactNode }) {
  const crop = picker.file ? picker.selection : undefined
  const src = crop ? picker.source : picker.preview
  return src ? (
    <img
      src={src}
      alt=""
      className="absolute w-full max-w-none"
      style={
        crop && {
          width: `${10000 / crop.width}%`,
          left: `${(-100 * crop.x) / crop.width}%`,
          top: `${(-100 * crop.y) / crop.height}%`,
        }
      }
    />
  ) : (
    children
  )
}

function EventPreview({
  fields,
  cover,
  logo,
  data,
  live = false,
}: {
  fields: FormData
  cover: PickerState
  logo: PickerState
  data?: ReturnType<typeof useSections>
  live?: boolean
}) {
  const value = (name: string) => String(fields.get(name) ?? '').trim()
  const timeZone = value('zone') || zone
  const start = value('start')
  const end = value('end')
  const startsAt = toInstant(wallClockPattern.test(start) ? start : '2027-06-18T18:30', timeZone)
  const online = value('location') === 'online'
  const format = online ? m.events_location_online() : m.events_location_in_person()
  const host = m.prototype_sample_org()
  return (
    <article className="@container space-y-6 wrap-anywhere">
      <section
        className={cn(
          'grid items-center gap-5 border-b-2 border-foreground pb-6 @3xl:grid-cols-[3fr_2fr] @3xl:gap-8',
          live && 'max-lg:grid-cols-[2fr_3fr] max-lg:gap-3',
        )}
      >
        <div className="@container relative grid aspect-video w-full min-w-0 overflow-hidden rounded-lg">
          <PreviewImage picker={cover}>
            <StubPanel barcode>
              <p className="my-auto text-center font-display text-[13cqw] uppercase">
                {startsAt.toLocaleDateString(getLocale(), {
                  timeZone,
                  day: 'numeric',
                  month: 'short',
                })}
              </p>
            </StubPanel>
          </PreviewImage>
        </div>
        <div className="min-w-0 space-y-3">
          <p className="flex items-center gap-2 text-xs font-bold tracking-wider uppercase before:h-2 before:w-5 before:shrink-0 before:bg-gold">
            {[value('category'), format].filter(Boolean).join(' · ')}
          </p>
          <h2 className={cn('text-4xl leading-tight @3xl:text-6xl', live && 'max-lg:text-xl')}>
            {value('title') || m.prototype_sample_title()}
          </h2>
          <div className="flex items-center gap-3">
            <div
              className={cn(
                'relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg border',
                live && 'max-lg:size-10',
              )}
            >
              <PreviewImage picker={logo}>
                <span className="grid size-full place-items-center bg-black font-display text-xl text-gold">
                  {host
                    .split(' ')
                    .map((word) => word[0])
                    .join('')}
                </span>
              </PreviewImage>
            </div>
            <p className="text-sm font-semibold">
              <span className="block font-normal text-muted-foreground">
                {m.events_public_hosted_by()}
              </span>
              {host}
            </p>
          </div>
        </div>
      </section>
      <div className="grid items-start gap-6 @3xl:grid-cols-[3fr_2fr] @3xl:gap-8">
        <div className="space-y-5">
          <dl className="grid gap-4 border-b pb-5 @xl:grid-cols-2 [&_dt]:text-xs [&_dt]:font-bold [&_dt]:tracking-wider [&_dt]:text-muted-foreground [&_dt]:uppercase">
            <div>
              <dt>{m.events_field_starts_at()}</dt>
              <dd>{formatInZone(startsAt, timeZone)}</dd>
            </div>
            {wallClockPattern.test(end) && (
              <div>
                <dt>{m.events_field_ends_at()}</dt>
                <dd>{formatInZone(toInstant(end, timeZone), timeZone)}</dd>
              </div>
            )}
            <div>
              <dt>{m.events_field_location()}</dt>
              <dd className="whitespace-pre-line">
                {online
                  ? format
                  : [value('venue'), value('address')].filter(Boolean).join('\n') ||
                    m.prototype_sample_venue()}
              </dd>
            </div>
          </dl>
          {!!data?.sessions.length && (
            <section className="space-y-2">
              <h3 className="text-2xl">{m.flow_agenda()}</h3>
              {data.sessions.map((session) => (
                <p key={session.id}>
                  <b>
                    {session.start} – {session.end}
                  </b>{' '}
                  · {session.title} {session.room}
                </p>
              ))}
            </section>
          )}
          <section className="space-y-2">
            <h3 className="text-2xl">{m.events_public_about()}</h3>
            <p className="whitespace-pre-line">
              {value('description') || m.prototype_sample_description()}
            </p>
          </section>
        </div>
        <Card>
          <CardHeader>
            <h3 className="text-2xl">{m.events_public_tickets()}</h3>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4">
              {data ? (
                data.tickets.map((ticket) => (
                  <p
                    key={ticket.id}
                    className="flex justify-between gap-3 border-t py-3 font-semibold"
                  >
                    <span>{ticket.name}</span>
                    {ticket.price
                      ? ticket.price.toLocaleString(getLocale(), {
                          style: 'currency',
                          currency: value('currency') || 'EUR',
                        })
                      : m.ticket_types_free()}
                  </p>
                ))
              ) : (
                <p className="flex justify-between gap-3 border-y py-4 font-semibold">
                  <span>{m.prototype_ticket()}</span>
                  {m.ticket_types_free()}
                </p>
              )}
              <Button disabled>{m.registration_register()}</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </article>
  )
}

function Picker({
  title,
  slot,
  picker,
}: {
  title: string
  slot: keyof typeof formats | 'profile'
  picker: PickerState
}) {
  const {
    file,
    setFile,
    result,
    setResult,
    selection,
    setSelection,
    mode,
    setMode,
    source,
    preview,
  } = picker
  const round = slot === 'profile'
  const { width, height, quality } = formats[round ? 'square' : slot]
  const input = useRef<HTMLInputElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  function apply() {
    const photo = image.current
    if (!photo || !selection) return
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      setError(true)
      return
    }
    const x = photo.naturalWidth / 100
    const y = photo.naturalHeight / 100
    context.drawImage(
      photo,
      selection.x * x,
      selection.y * y,
      selection.width * x,
      selection.height * y,
      0,
      0,
      width,
      height,
    )
    setBusy(true)
    canvas.toBlob(
      (blob) => {
        setBusy(false)
        if (!blob) {
          setError(true)
          return
        }
        setResult(blob)
        setFile(null)
      },
      'image/webp',
      quality,
    )
  }
  const cropProps = {
    image,
    source,
    round,
    aspect: width / height,
    selection,
    onChange: setSelection,
    onError: () => setError(true),
  }
  return (
    <div className="@container/picker min-w-0 space-y-3">
      <div>
        <h3 className="text-xl">{title}</h3>
        <p className="text-sm text-muted-foreground">
          {slot === 'cover' ? '16:9' : '1:1'} · {width} × {height}
          {slot === 'square' && <> · {m.prototype_demo()}</>}
        </p>
      </div>
      <input
        hidden
        type="file"
        ref={input}
        accept="image/jpeg,image/png,image/webp"
        aria-label={title}
        onChange={(event) => {
          const selected = event.target.files?.[0]
          event.target.value = ''
          if (!selected) return
          setSelection(undefined)
          setError(false)
          setFile(selected)
        }}
      />
      {file ? (
        <>
          <Choices title={m.prototype_style()} options={styles} value={mode} select={setMode} />
          {source &&
            (mode === 'photo' || mode === 'fixed' ? (
              <DragPhoto key={mode} {...cropProps} fixed={mode === 'fixed'} />
            ) : (
              <FullImageCrop {...cropProps} mode={mode} />
            ))}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {m.prototype_error()}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" disabled={busy} variant="ghost" onClick={() => setFile(null)}>
              {m.prototype_cancel()}
            </Button>
            <Button size="sm" disabled={busy || !selection} onClick={apply}>
              {m.prototype_apply()}
            </Button>
          </div>
        </>
      ) : result ? (
        <>
          {preview && (
            <img
              src={preview}
              alt={title}
              className={cn('w-full', round ? 'rounded-full' : 'rounded-lg')}
            />
          )}
          <output className="block text-sm tabular-nums">
            {result.type} · {m.prototype_bytes({ bytes: result.size.toLocaleString() })}
          </output>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
              {m.prototype_replace()}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setResult(null)}>
              {m.prototype_remove()}
            </Button>
          </div>
        </>
      ) : (
        <div
          className={cn(
            'grid place-content-center gap-2 border-2 border-dashed bg-muted text-center',
            round ? 'rounded-full' : 'rounded-lg',
          )}
          style={{ aspectRatio: width / height }}
        >
          <Button variant="outline" onClick={() => input.current?.click()}>
            <ImagePlus />
            {m.prototype_choose()}
          </Button>
          <p className="text-xs text-muted-foreground">{m.prototype_choose_hint()}</p>
        </div>
      )}
    </div>
  )
}

function DragPhoto({
  fixed,
  image,
  source,
  round,
  aspect,
  selection,
  onChange,
  onError,
}: Omit<ComponentProps<typeof FullImageCrop>, 'mode'> & { fixed: boolean }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const frameHeight = aspect === 1 ? 80 : 60
  return (
    <>
      <div
        className="relative overflow-hidden rounded-lg bg-muted"
        style={{ aspectRatio: fixed ? (aspect * frameHeight) / 80 : aspect }}
      >
        <Cropper
          style={
            fixed
              ? {
                  containerStyle: { inset: `${(100 - frameHeight) / 2}% 10%`, overflow: 'visible' },
                  cropAreaStyle: { borderColor: 'white' },
                }
              : {}
          }
          image={source}
          cropShape={round ? 'round' : 'rect'}
          aspect={aspect}
          objectFit="cover"
          crop={crop}
          onCropChange={setCrop}
          zoom={zoom}
          onZoomChange={setZoom}
          {...(selection && { initialCroppedAreaPercentages: selection })}
          onCropAreaChange={(area) => onChange(area)}
          setImageRef={(ref) => {
            image.current = ref.current
          }}
          mediaProps={{ onError, alt: '' }}
        />
        {fixed && (
          <div
            className="pointer-events-none absolute inset-0 backdrop-grayscale"
            style={
              round
                ? {
                    maskImage: 'radial-gradient(circle closest-side, transparent 80%, black 80%)',
                  }
                : {
                    maskImage: 'linear-gradient(black, black), linear-gradient(black, black)',
                    maskSize: `100% 100%, 80% ${frameHeight}%`,
                    maskPosition: 'center',
                    maskRepeat: 'no-repeat',
                    maskComposite: 'exclude',
                  }
            }
          />
        )}
      </div>
      <Label>
        {m.prototype_zoom()}
        <input
          className="min-w-0 flex-1 accent-primary"
          type="range"
          min="1"
          max="3"
          step="0.01"
          value={zoom}
          onChange={(event) => setZoom(event.target.valueAsNumber)}
        />
        {zoom.toFixed(2)}×
      </Label>
      <p className="text-sm text-muted-foreground">{m.prototype_crop_hint()}</p>
    </>
  )
}
