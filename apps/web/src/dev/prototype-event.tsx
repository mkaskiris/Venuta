import { currencies } from '@venuta/core/rules'
import { ArrowRight, ImagePlus } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import Cropper, { type Area } from 'react-easy-crop'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { Textarea } from '#/components/ui/textarea'
import { m } from '#/paraglide/messages'

export default function PrototypeEvent() {
  const [cover, setCover] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  function switchStep() {
    setCover(!cover)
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
              aria-current={index === Number(cover) ? 'step' : undefined}
              className="border-b-2 py-2 text-muted-foreground aria-current:border-primary aria-current:text-foreground"
            >
              {step}
            </span>
          ))}
        </h2>
      </header>
      <div hidden={cover}>
        <Details next={switchStep} />
      </div>
      {cover && (
        <div className="grid items-start gap-8 md:grid-cols-[2fr_1fr]">
          <section className="min-w-0 space-y-5">
            <Picker title={m.prototype_event_cover()} slot="cover" />
            <div className="flex justify-end gap-2 border-t pt-4">
              <Button variant="ghost" onClick={switchStep}>
                {m.prototype_skip()}
              </Button>
              <Button onClick={switchStep}>{m.prototype_done()}</Button>
            </div>
          </section>
          <aside className="min-w-0 space-y-2 border-t pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-6">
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
function Details({ next }: { next: () => void }) {
  const [online, setOnline] = useState(false)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const zones = new Set([zone, ...Intl.supportedValuesOf('timeZone')])
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        next()
      }}
    >
      <Field id="title" label={m.events_field_title()} />
      <Field id="category" label={m.events_field_category()} />
      <Field id="description" label={m.events_field_description()}>
        <Textarea id="description" />
      </Field>
      <div className="grid gap-4 border-t pt-4 md:grid-cols-3">
        <Field id="start" label={m.events_field_starts_at()}>
          <Input id="start" type="datetime-local" />
          <p className="text-sm text-muted-foreground">{m.events_field_times_hint()}</p>
        </Field>
        <Field id="end" label={m.events_field_ends_at()}>
          <Input id="end" type="datetime-local" />
        </Field>
        <Field id="zone" label={m.events_field_time_zone()}>
          <NativeSelect id="zone" defaultValue={zone}>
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

function Picker({ title, slot }: { title: string; slot: keyof typeof formats }) {
  const { width, height, quality } = formats[slot]
  const input = useRef<HTMLInputElement>(null)
  const image = useRef<RefObject<HTMLImageElement> | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<Blob | null>(null)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [area, setArea] = useState<Area>()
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
  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-bold">{title}</h3>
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
          setArea(undefined)
          setError(false)
          setFile(selected)
        }}
      />
      <div
        className="relative grid place-items-center overflow-hidden rounded-lg bg-muted"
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
              onCropAreaChange={(_, pixels) => setArea(pixels)}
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
}
