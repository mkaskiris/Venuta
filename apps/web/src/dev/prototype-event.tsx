import { currencies } from '@venuta/core/rules'
import { cn } from 'cn'
import { ArrowRight, ImagePlus } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import Cropper, { type Area } from 'react-easy-crop'
import { Button } from '#/components/ui/button'
import { StubPanel } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { Textarea } from '#/components/ui/textarea'
import { formatInZone, toInstant, wallClockPattern } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

const layouts = [
  { id: 'split', label: m.prototype_split },
  { id: 'wide', label: m.prototype_wide },
  { id: 'live', label: m.prototype_live },
] as const

type Layout = (typeof layouts)[number]['id']
type PreviewDetails = { title: string; startsAt: Date; timeZone: string }

export default function PrototypeEvent() {
  const [event, setEvent] = useState<PreviewDetails>()
  const [layout, setLayout] = useState<Layout>('split')
  const heading = useRef<HTMLHeadingElement>(null)
  function switchStep(details?: PreviewDetails) {
    setEvent(details)
    heading.current?.focus()
    window.scrollTo(0, 0)
  }
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-8">
      <header className="space-y-3">
        <PosterHeadline size="compact">{m.events_new_title()}</PosterHeadline>
        <p className="text-sm text-muted-foreground">{m.prototype_note()}</p>
        <h2
          tabIndex={-1}
          ref={heading}
          className="grid grid-cols-2 text-sm font-bold uppercase tracking-wider outline-none"
        >
          {[m.prototype_details(), m.prototype_cover()].map((step, index) => (
            <span
              key={step}
              aria-current={index === (event ? 1 : 0) ? 'step' : undefined}
              className="border-b-2 py-2 text-muted-foreground aria-current:border-primary aria-current:text-foreground"
            >
              {step}
            </span>
          ))}
        </h2>
      </header>
      <div hidden={!!event}>
        <Details next={switchStep} />
      </div>
      {event && (
        <div
          className={cn('grid items-start gap-6', layout === 'split' && 'md:grid-cols-[2fr_1fr]')}
        >
          <fieldset className="col-span-full grid min-w-0 grid-cols-3 gap-1 rounded-lg bg-card p-1">
            <legend className="sr-only">{m.prototype_layout()}</legend>
            {layouts.map(({ id, label }) => (
              <Button
                key={id}
                variant={layout === id ? 'default' : 'ghost'}
                aria-pressed={layout === id}
                onClick={() => setLayout(id)}
              >
                {label()}
              </Button>
            ))}
          </fieldset>
          <section
            className={cn(
              'grid min-w-0 items-start gap-5',
              layout === 'live' && 'md:grid-cols-[3fr_2fr]',
            )}
          >
            <Picker
              title={m.prototype_event_cover()}
              slot="cover"
              finish={() => switchStep()}
              event={event}
              layout={layout}
            />
          </section>
          <aside
            className={cn(
              'min-w-0 space-y-2 border-t pt-5',
              layout === 'split'
                ? 'md:border-t-0 md:border-l md:pt-0 md:pl-6'
                : 'mx-auto w-full max-w-xs',
            )}
          >
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              {m.prototype_demo()}
            </p>
            <Picker title={m.prototype_square()} slot="square" />
          </aside>
        </div>
      )}
    </main>
  )
}

function Field({ id, label, children }: { id: string; label: string; children?: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children ?? <Input id={id} />}
    </div>
  )
}
function Details({ next }: { next: (details: PreviewDetails) => void }) {
  const [online, setOnline] = useState(false)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const zones = new Set([zone, ...Intl.supportedValuesOf('timeZone')])
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        const start = String(fields.get('start'))
        const timeZone = String(fields.get('zone'))
        next({
          title: String(fields.get('title')).trim() || m.prototype_sample_title(),
          startsAt: toInstant(wallClockPattern.test(start) ? start : '2027-06-18T18:30', timeZone),
          timeZone,
        })
      }}
    >
      <Field id="title" label={m.events_field_title()}>
        <Input id="title" name="title" />
      </Field>
      <Field id="category" label={m.events_field_category()} />
      <Field id="description" label={m.events_field_description()}>
        <Textarea id="description" />
      </Field>
      <div className="grid gap-4 border-t pt-4 md:grid-cols-3">
        <Field id="start" label={m.events_field_starts_at()}>
          <Input id="start" name="start" type="datetime-local" />
          <p className="text-sm text-muted-foreground">{m.events_field_times_hint()}</p>
        </Field>
        <Field id="end" label={m.events_field_ends_at()}>
          <Input id="end" type="datetime-local" />
        </Field>
        <Field id="zone" label={m.events_field_time_zone()}>
          <NativeSelect id="zone" name="zone" defaultValue={zone}>
            {[...zones].map((value) => (
              <NativeSelectOption key={value}>{value}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <div className="grid gap-4 border-t pt-4 sm:grid-cols-[auto_1fr]">
        <Field id="location" label={m.events_field_location()}>
          <NativeSelect
            id="location"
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
              <Textarea id="address" />
            </Field>
          </div>
        )}
      </div>
      <div className="border-t pt-4">
        <Field id="currency" label={m.events_field_currency()}>
          <NativeSelect id="currency" defaultValue="EUR">
            {currencies.map((code) => (
              <NativeSelectOption key={code}>{code}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Label>
        <input type="checkbox" />
        {m.events_named_tickets()}
      </Label>
      <div className="flex justify-end">
        <Button type="submit">
          {m.prototype_next()}
          <ArrowRight />
        </Button>
      </div>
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

function EventPreview({
  event,
  src,
  crop,
}: {
  event: PreviewDetails
  src: string
  crop: Area | undefined
}) {
  const { title, startsAt, timeZone } = event
  return (
    <aside className="min-w-0 space-y-3">
      <h3 className="text-xl">{m.prototype_preview()}</h3>
      <article className="overflow-hidden rounded-lg border bg-card">
        <div className="relative grid aspect-video overflow-hidden">
          {src ? (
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
            <StubPanel barcode>
              <p className="my-auto text-center font-display text-5xl uppercase">
                {startsAt.toLocaleDateString(getLocale(), {
                  timeZone,
                  day: 'numeric',
                  month: 'short',
                })}
              </p>
            </StubPanel>
          )}
        </div>
        <div className="space-y-2 p-4">
          <p className="flex items-center gap-2 text-xs font-bold tracking-wider uppercase before:h-2 before:w-5 before:bg-gold">
            {formatInZone(startsAt, timeZone)}
          </p>
          <h3 className="text-3xl leading-tight wrap-anywhere">{title}</h3>
        </div>
      </article>
    </aside>
  )
}

type PickerProps =
  | { slot: 'square'; title: string }
  | { slot: 'cover'; title: string; finish: () => void; event: PreviewDetails; layout: Layout }

function Picker(props: PickerProps) {
  const { title, slot } = props
  const wide = slot === 'cover' && props.layout === 'wide'
  const { width, height, quality } = formats[slot]
  const input = useRef<HTMLInputElement>(null)
  const image = useRef<RefObject<HTMLImageElement> | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<Blob | null>(null)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [selection, setSelection] = useState<{ percentages: Area; pixels: Area }>()
  const area = selection?.pixels
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const source = useObjectUrl(file)
  const preview = useObjectUrl(result)
  function apply() {
    const photo = image.current?.current
    if (!photo || !area) return
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      setError(true)
      return
    }
    context.drawImage(photo, area.x, area.y, area.width, area.height, 0, 0, width, height)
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
  const editor = (
    <div className="min-w-0 space-y-3">
      <div className={wide ? 'space-y-1 text-center' : undefined}>
        <h3 className={wide ? 'text-3xl' : 'text-xl'}>{title}</h3>
        <p className="text-sm text-muted-foreground">
          {slot === 'cover' ? '16:9' : '1:1'} · {width} × {height}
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
          setCrop({ x: 0, y: 0 })
          setZoom(1)
          setSelection(undefined)
          setError(false)
          setFile(selected)
        }}
      />
      <div
        className={cn(
          'relative grid place-items-center overflow-hidden rounded-lg bg-muted',
          wide && 'max-sm:-mx-4',
        )}
        style={{ aspectRatio: width / height }}
      >
        {file ? (
          source && (
            <Cropper
              image={source}
              aspect={width / height}
              objectFit="cover"
              crop={crop}
              onCropChange={setCrop}
              zoom={zoom}
              onZoomChange={setZoom}
              onCropAreaChange={(percentages, pixels) => setSelection({ percentages, pixels })}
              setImageRef={(ref) => {
                image.current = ref
              }}
              mediaProps={{ onError: () => setError(true), alt: title }}
            />
          )
        ) : result ? (
          preview && <img src={preview} alt={title} />
        ) : (
          <div className="absolute inset-0 grid place-content-center gap-2 rounded-lg border-2 border-dashed text-center">
            <Button variant="outline" onClick={() => input.current?.click()}>
              <ImagePlus />
              {m.prototype_choose()}
            </Button>
            <p className="text-xs text-muted-foreground">{m.prototype_choose_hint()}</p>
          </div>
        )}
      </div>
      {file ? (
        <>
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
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {m.prototype_error()}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" disabled={busy} variant="ghost" onClick={() => setFile(null)}>
              {m.prototype_cancel()}
            </Button>
            <Button size="sm" disabled={busy || !area} onClick={apply}>
              {m.prototype_apply()}
            </Button>
          </div>
        </>
      ) : (
        result && (
          <>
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
        )
      )}
    </div>
  )
  return (
    <>
      {editor}
      {slot === 'cover' && props.layout === 'live' && (
        <EventPreview
          event={props.event}
          src={file && selection ? source : preview}
          crop={file ? selection?.percentages : undefined}
        />
      )}
      {slot === 'cover' && (
        <div className="col-span-full flex justify-end gap-2 border-t pt-4">
          {!file && !result && (
            <Button variant="ghost" onClick={props.finish}>
              {m.prototype_skip()}
            </Button>
          )}
          <Button disabled={!!file} onClick={props.finish}>
            {m.prototype_done()}
          </Button>
        </div>
      )}
    </>
  )
}
